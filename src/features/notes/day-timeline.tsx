import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { EventSheet, type EventDraft } from '@/features/calendar/event-sheet';
import { eventsOn, useEvents, type CalendarEvent } from '@/features/calendar/events';

import { colorOf } from './categories';
import { dayPage, formatMinutes, formatTimeRange, indentOf, isTask, isTimed, sortByTime, type Block, type Note } from './model';
import { NotesStore, getDayPage } from './store';

/** Height of one hour on the timeline. */
const HOUR = 60;
const STEP = 15;
/** A task with only a start ("around 9") is drawn this tall. */
const ROUGH_HEIGHT = 30;
const MIN_HEIGHT = 26;
const DEFAULT_FIRST_HOUR = 7;
const DEFAULT_LAST_HOUR = 23;
const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

/** Top-level tasks with text: the ones that can be planned into the day. */
const plannable = (blocks: Block[]) => blocks.filter((b) => isTask(b) && indentOf(b) === 0 && b.text.trim() !== '');

const endOf = (b: Block) => (typeof b.end === 'number' ? b.end : (b.start ?? 0) + (ROUGH_HEIGHT / HOUR) * 60);
/** How long a new event made by holding one finger is. */
const NEW_LENGTH = 60;
const HOLD_MS = 350;

/** One thing drawn on the timeline: a planned task, or a calendar event's part on this day. */
type Item =
  | { kind: 'task'; id: string; block: Block; start: number; end: number }
  | {
      kind: 'event';
      id: string;
      event: CalendarEvent;
      start: number;
      end: number;
    };

const toMinutes = (time: string | null, fallback: number) => {
  if (!time) return fallback;
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** "HH:MM" for the event sheet; 1440 is written as the last minute of the day. */
const toTime = (minutes: number) => {
  const m = Math.min(23 * 60 + 59, Math.max(0, minutes));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** The timed events on `day`; one that runs over midnight shows its part on this day. */
function eventItems(events: CalendarEvent[], day: string): Item[] {
  return eventsOn(events, day)
    .filter((e) => !e.allDay)
    .map((event) => {
      const start = event.start === day ? toMinutes(event.startTime, 0) : 0;
      const end = event.end === day ? toMinutes(event.endTime, 1440) : 1440;
      return {
        kind: 'event' as const,
        id: event.id,
        event,
        start,
        end: Math.max(end, start + STEP),
      };
    });
}

/**
 * Lays overlapping items side by side: each gets a lane, and every item in a
 * cluster of overlapping ones shares the cluster's lane count.
 */
function layout(items: Item[]): { item: Item; lane: number; lanes: number }[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: { item: Item; lane: number; lanes: number }[] = [];
  let cluster: { item: Item; lane: number; lanes: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    cluster.forEach((c) => (c.lanes = laneEnds.length));
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = item.end;
    clusterEnd = Math.max(clusterEnd, item.end);
    cluster.push({ item, lane, lanes: 0 });
  }
  close();
  return out;
}

function useNowMinutes(active: boolean): number {
  const read = () => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(read()), 60_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

type Editing = { blockId: string | null; start: number };
/** The new event being drawn by holding the timeline, in minutes. */
type Ghost = { start: number; end: number };

/**
 * The day split into hours, below the day's list. Tap a task (or an empty hour)
 * to plan when it happens: from–to, or just roughly when. Planned tasks also put
 * the checklist above in their time order. Holding the timeline makes a new
 * event where the finger is (two fingers: from one to the other); the day's
 * calendar events show here too.
 */
export function DayTimeline({ notes, day, isToday }: { notes: Note[]; day: string; isToday: boolean }) {
  const blocks = dayPage(notes, day)?.blocks ?? [];
  const tasks = plannable(blocks);
  const timed = tasks.filter(isTimed);
  const unplanned = tasks.filter((b) => !isTimed(b));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const now = useNowMinutes(isToday);
  const allEvents = useEvents();
  const allDayEvents = eventsOn(allEvents, day).filter((e) => e.allDay);
  const items: Item[] = [
    ...timed.map((block) => ({
      kind: 'task' as const,
      id: block.id,
      block,
      start: block.start ?? 0,
      end: endOf(block),
    })),
    ...eventItems(allEvents, day),
  ];

  const earliest = Math.min(...items.map((i) => i.start), isToday ? now : 1440);
  const latest = Math.max(...items.map((i) => i.end), isToday ? now : 0);
  const firstHour = Math.min(DEFAULT_FIRST_HOUR, Math.floor(earliest / 60));
  const lastHour = Math.min(24, Math.max(DEFAULT_LAST_HOUR, Math.ceil(latest / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const y = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR;

  const closeEventSheet = () => {
    setEventDraft(null);
    setGhost(null);
  };

  // Where the fingers are, from React Native's own touch events (screen y). The hold
  // gesture has no touch callbacks of its own: those crashed the app on Android while
  // scrolling. The grid's screen y is measured when a finger lands.
  const gridRef = useRef<ComponentRef<typeof View>>(null);
  const gridTop = useRef<number | null>(null);
  const fingers = useRef<number[]>([]);
  const held = useRef<{ start: number; end: number; twoFingers: boolean } | null>(null);
  const readFingers = (e: GestureResponderEvent) => {
    fingers.current = Array.from(e.nativeEvent.touches ?? [], (t) => t.pageY);
  };

  const clampGhost = (start: number, end: number) => {
    const lo = firstHour * 60;
    const hi = lastHour * 60;
    const s = Math.max(lo, Math.min(hi - STEP, start));
    return { start: s, end: Math.max(s + STEP, Math.min(hi, end)) };
  };

  /** The hold began: one finger puts a 1-hour event where it is, two fingers span from one to the other. */
  const startHold = (minute: number) => {
    const top = gridTop.current;
    const ys = fingers.current;
    let next: Ghost;
    if (ys.length >= 2 && top !== null) {
      const minuteAt = (pageY: number) => firstHour * 60 + ((pageY - top) / HOUR) * 60;
      const snap = (m: number) => Math.round(m / STEP) * STEP;
      next = clampGhost(snap(minuteAt(Math.min(...ys))), snap(minuteAt(Math.max(...ys))));
    } else {
      next = clampGhost(minute, minute + NEW_LENGTH);
    }
    held.current = { ...next, twoFingers: ys.length >= 2 && top !== null };
    setGhost(next);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };
  /** One finger moved while holding: the event follows it. */
  const moveHold = (minute: number) => {
    const current = held.current;
    if (!current || current.twoFingers) return;
    const next = clampGhost(minute, minute + (current.end - current.start));
    if (next.start === current.start) return;
    held.current = { ...current, ...next };
    setGhost(next);
    Haptics.selectionAsync();
  };
  const endHold = () => {
    const current = held.current;
    held.current = null;
    if (!current) return;
    setGhost({ start: current.start, end: current.end });
    setEventDraft({
      range: { start: day, end: day },
      times: { start: toTime(current.start), end: toTime(current.end) },
    });
  };

  const firstMinute = useSharedValue(firstHour * 60);
  useEffect(() => {
    firstMinute.set(firstHour * 60);
  }, [firstHour, firstMinute]);
  const lastSent = useSharedValue(-1);

  const hold = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    onActivate: (e) => {
      'worklet';
      const minute = Math.floor((firstMinute.get() + (e.y / HOUR) * 60) / STEP) * STEP;
      lastSent.set(minute);
      scheduleOnRN(startHold, minute);
    },
    onUpdate: (e) => {
      'worklet';
      const minute = Math.floor((firstMinute.get() + (e.y / HOUR) * 60) / STEP) * STEP;
      if (minute === lastSent.get()) return;
      lastSent.set(minute);
      scheduleOnRN(moveHold, minute);
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(endHold);
    },
    onFinalize: () => {
      'worklet';
      lastSent.set(-1);
    },
  });

  const save = (blockId: string, change: Pick<Block, 'start' | 'end'>) => {
    const current = getDayPage(day)?.blocks ?? [];
    NotesStore.setDayBlocks(day, sortByTime(current.map((b) => (b.id === blockId ? { ...b, ...change } : b))));
    setEditing(null);
  };

  return (
    <View style={styles.card}>
      <View style={styles.titleRow}>
        <AppText variant="heading">Napirend</AppText>
        {timed.length > 0 && (
          <AppText variant="small" color="inkMuted">
            {timed.length} beosztva
          </AppText>
        )}
      </View>

      {tasks.length === 0 ? (
        <AppText variant="small" color="inkMuted">
          Tartsd lenyomva az idővonalat egy új eseményhez. Két ujjal a hosszát is megadhatod.
        </AppText>
      ) : unplanned.length > 0 ? (
        <View style={styles.pending}>
          <AppText variant="small" color="inkMuted">
            Koppints egy feladatra vagy egy órára, és add meg, mikor csinálod:
          </AppText>
          <View style={styles.chips}>
            {unplanned.map((b) => (
              <Pressable
                key={b.id}
                accessibilityRole="button"
                accessibilityLabel={`${b.text} beosztása`}
                onPress={() =>
                  setEditing({
                    blockId: b.id,
                    start: defaultStart(timed, isToday ? now : null),
                  })
                }
                style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
                <View style={[styles.chipDot, { backgroundColor: colorOf(b.color) ?? Colors.blue }]} />
                <AppText variant="small" numberOfLines={1} style={[styles.chipText, b.done && styles.doneText]}>
                  {b.text}
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {allDayEvents.length > 0 && (
        <View style={styles.chips}>
          {allDayEvents.map((event) => (
            <Pressable
              key={event.id}
              accessibilityRole="button"
              accessibilityLabel={`${event.title || 'Esemény'}, egész nap`}
              onPress={() => setEventDraft({ event })}
              style={({ pressed }) => [styles.chip, { backgroundColor: colorOf(event.color) ?? Colors.blue }, pressed && styles.pressed]}>
              <AppText variant="small" color="onAccent" numberOfLines={1} style={styles.chipText}>
                {event.title || 'Esemény'}
              </AppText>
            </Pressable>
          ))}
        </View>
      )}

      <GestureDetector gesture={hold}>
        <Animated.View
          ref={gridRef}
          collapsable={false}
          onTouchStart={(e) => {
            readFingers(e);
            gridRef.current?.measure((_x, _y, _w, _h, _pageX, pageY) => {
              gridTop.current = pageY;
            });
          }}
          onTouchMove={readFingers}
          onTouchEnd={readFingers}
          style={[styles.grid, { height: hours.length * HOUR }]}>
          {hours.map((hour) => (
            <Pressable
              key={hour}
              accessibilityRole="button"
              accessibilityLabel={`${hour}:00 beosztása`}
              disabled={tasks.length === 0}
              onPress={(e) => {
                const offset = Math.floor((e.nativeEvent.locationY / HOUR) * 2) * 30;
                setEditing({
                  blockId: null,
                  start: hour * 60 + Math.max(0, Math.min(30, offset)),
                });
              }}
              style={({ pressed }) => [styles.hourRow, { top: (hour - firstHour) * HOUR }, pressed && styles.hourPressed]}>
              <AppText variant="small" color="inkMuted" style={styles.hourLabel}>
                {`${hour}:00`}
              </AppText>
              <View style={styles.hourLine} />
            </Pressable>
          ))}

          <View pointerEvents="box-none" style={styles.lane}>
            {layout(items).map(({ item, lane, lanes }) => {
              const position = {
                left: `${(lane / lanes) * 100}%` as const,
                width: `${100 / lanes}%` as const,
              };
              if (item.kind === 'event') {
                const { event } = item;
                const top = y(item.start);
                const height = Math.max(MIN_HEIGHT, y(item.end) - top - 2);
                const tint = colorOf(event.color) ?? Colors.blue;
                const range = `${formatMinutes(item.start)}–${item.end >= 1440 ? '24:00' : formatMinutes(item.end)}`;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${event.title || 'Esemény'}, ${range}`}
                    onPress={() => setEventDraft({ event })}
                    style={({ pressed }) => [
                      styles.event,
                      {
                        top,
                        height,
                        ...position,
                        backgroundColor: tint,
                        borderColor: tint,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <AppText variant="small" color="onAccent" numberOfLines={height > 44 ? 2 : 1} style={styles.eventTitle}>
                      {event.title || 'Esemény'}
                    </AppText>
                    {(height > 40 || lanes === 1) && (
                      <AppText variant="small" color="onAccent" numberOfLines={1} style={styles.eventTime}>
                        {range}
                      </AppText>
                    )}
                  </Pressable>
                );
              }
              const { block } = item;
              const start = item.start;
              const rough = typeof block.end !== 'number';
              const top = y(start);
              const height = rough ? ROUGH_HEIGHT : Math.max(MIN_HEIGHT, y(block.end ?? start) - top - 2);
              const tint = colorOf(block.color) ?? Colors.blue;
              return (
                <Pressable
                  key={block.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${block.text}, ${formatTimeRange(block)}`}
                  onPress={() => setEditing({ blockId: block.id, start })}
                  style={({ pressed }) => [
                    styles.event,
                    {
                      top,
                      height,
                      ...position,
                      backgroundColor: rough ? Colors.surfaceHigh : tint,
                      borderColor: tint,
                    },
                    rough && styles.eventRough,
                    block.done && styles.eventDone,
                    pressed && styles.pressed,
                  ]}>
                  <AppText
                    variant="small"
                    color={rough ? 'ink' : 'onAccent'}
                    numberOfLines={height > 44 ? 2 : 1}
                    style={[styles.eventTitle, block.done && styles.doneText]}>
                    {block.text}
                  </AppText>
                  {(height > 40 || lanes === 1) && (
                    <AppText variant="small" color={rough ? 'inkMuted' : 'onAccent'} numberOfLines={1} style={styles.eventTime}>
                      {formatTimeRange(block)}
                    </AppText>
                  )}
                </Pressable>
              );
            })}

            {ghost && (
              <View
                pointerEvents="none"
                style={[
                  styles.event,
                  styles.ghost,
                  {
                    top: y(ghost.start),
                    height: Math.max(MIN_HEIGHT, y(ghost.end) - y(ghost.start) - 2),
                    left: 0,
                    width: '100%',
                  },
                ]}>
                <AppText variant="small" style={styles.eventTitle}>
                  Új esemény
                </AppText>
                <AppText variant="small" color="inkMuted" numberOfLines={1}>
                  {`${formatMinutes(ghost.start)}–${ghost.end >= 1440 ? '24:00' : formatMinutes(ghost.end)}`}
                </AppText>
              </View>
            )}
          </View>

          {isToday && now >= firstHour * 60 && now <= lastHour * 60 && (
            <View pointerEvents="none" style={[styles.now, { top: y(now) - 1 }]}>
              <View style={styles.nowDot} />
              <View style={styles.nowLine} />
            </View>
          )}
        </Animated.View>
      </GestureDetector>

      <EventSheet draft={eventDraft} onClose={closeEventSheet} />

      {editing && (
        <TimeSheet
          tasks={tasks}
          editing={editing}
          onPickTask={(blockId) => setEditing({ ...editing, blockId })}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </View>
  );
}

/** Where a newly planned task starts: after the last planned one, or the next full hour today. */
function defaultStart(timed: Block[], now: number | null): number {
  const after = Math.max(0, ...timed.map((b) => (typeof b.end === 'number' ? b.end : (b.start ?? 0) + 60)));
  const base = timed.length > 0 ? after : now !== null ? Math.ceil((now + 1) / 60) * 60 : 9 * 60;
  return Math.min(23 * 60, Math.ceil(base / STEP) * STEP);
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** The sheet that plans one task: first which task (from an empty hour), then from–to. */
function TimeSheet({
  tasks,
  editing,
  onPickTask,
  onSave,
  onClose,
}: {
  tasks: Block[];
  editing: Editing;
  onPickTask(blockId: string): void;
  onSave(blockId: string, change: Pick<Block, 'start' | 'end'>): void;
  onClose(): void;
}) {
  const insets = useSafeAreaInsets();
  const block = tasks.find((b) => b.id === editing.blockId) ?? null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable accessibilityLabel="Bezárás" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
        <View style={styles.sheetInner}>
          {block ? (
            <TimeEditor key={block.id} block={block} initialStart={editing.start} onSave={onSave} onClose={onClose} />
          ) : (
            <>
              <AppText variant="heading">Mit csinálsz {formatMinutes(editing.start)}-kor?</AppText>
              <ScrollView style={styles.pickList} contentContainerStyle={styles.pickListInner}>
                {tasks.map((b) => (
                  <Pressable
                    key={b.id}
                    accessibilityRole="button"
                    onPress={() => onPickTask(b.id)}
                    style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}>
                    <View style={[styles.chipDot, { backgroundColor: colorOf(b.color) ?? Colors.blue }]} />
                    <AppText numberOfLines={1} style={[styles.flex, b.done && styles.doneText]}>
                      {b.text}
                    </AppText>
                    {isTimed(b) && (
                      <AppText variant="small" color="inkMuted">
                        {formatTimeRange(b)}
                      </AppText>
                    )}
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

function TimeEditor({
  block,
  initialStart,
  onSave,
  onClose,
}: {
  block: Block;
  initialStart: number;
  onSave(blockId: string, change: Pick<Block, 'start' | 'end'>): void;
  onClose(): void;
}) {
  const wasTimed = isTimed(block);
  const [start, setStart] = useState(() => clamp(wasTimed ? (block.start ?? initialStart) : initialStart, 0, 1440 - STEP));
  // null: only roughly when ("kb."), no end.
  const [length, setLength] = useState<number | null>(() =>
    wasTimed ? (typeof block.end === 'number' ? Math.max(STEP, block.end - (block.start ?? 0)) : null) : 60,
  );
  const end = length === null ? null : Math.min(1440, start + length);

  const shiftStart = (delta: number) => setStart((s) => clamp(s + delta, 0, 1440 - STEP));
  const shiftEnd = (delta: number) => setLength((l) => (l === null ? l : clamp(l + delta, STEP, 1440 - start)));

  return (
    <>
      <View style={styles.editorHead}>
        <AppText variant="small" color="inkMuted">
          {wasTimed ? 'Időpont módosítása' : 'Beosztás a napba'}
        </AppText>
        <AppText variant="heading" numberOfLines={2}>
          {block.text}
        </AppText>
      </View>

      <Stepper label="Kezdés" value={formatMinutes(start)} onShift={shiftStart} />

      <View style={styles.durations}>
        <DurationChip label="Csak kb." active={length === null} onPress={() => setLength(null)} />
        {DURATIONS.map((d) => (
          <DurationChip key={d} label={durationLabel(d)} active={length === d} onPress={() => setLength(clamp(d, STEP, 1440 - start))} />
        ))}
      </View>

      {end !== null ? (
        <Stepper label="Vége" value={end >= 1440 ? '24:00' : formatMinutes(end)} onShift={shiftEnd} />
      ) : (
        <AppText variant="small" color="inkMuted">
          Nincs pontos vége: kb. {formatMinutes(start)} körül csinálod.
        </AppText>
      )}

      <View style={styles.actions}>
        {wasTimed && (
          <PillButton label="Kivétel" kind="outline" style={styles.action} onPress={() => onSave(block.id, { start: null, end: null })} />
        )}
        {!wasTimed && <PillButton label="Mégse" kind="outline" style={styles.action} onPress={onClose} />}
        <PillButton label="Mentés" style={styles.action} onPress={() => onSave(block.id, { start, end })} />
      </View>
    </>
  );
}

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} p`;
  const hours = minutes / 60;
  return `${String(hours).replace('.', ',')} ó`;
}

function Stepper({ label, value, onShift }: { label: string; value: string; onShift(delta: number): void }) {
  return (
    <View style={styles.stepper}>
      <AppText variant="bodyStrong" style={styles.stepperLabel}>
        {label}
      </AppText>
      <StepButton label="−1 ó" onPress={() => onShift(-60)} />
      <StepButton label="−15" onPress={() => onShift(-STEP)} />
      <AppText variant="heading" style={styles.stepperValue}>
        {value}
      </AppText>
      <StepButton label="+15" onPress={() => onShift(STEP)} />
      <StepButton label="+1 ó" onPress={() => onShift(60)} />
    </View>
  );
}

function StepButton({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
      <AppText variant="small">{label}</AppText>
    </Pressable>
  );
}

function DurationChip({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.duration, active && styles.durationActive]}>
      <AppText variant="small" color={active ? 'onAccent' : 'ink'}>
        {label}
      </AppText>
    </Pressable>
  );
}

const LABEL_WIDTH = 46;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    padding: Spacing.md,
    paddingLeft: Spacing.lg,
    gap: Spacing.md,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  pending: { gap: Spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    maxWidth: '100%',
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  chipDot: { width: 10, height: 10, borderRadius: 5 },
  chipText: { flexShrink: 1 },
  doneText: { textDecorationLine: 'line-through', opacity: 0.7 },
  pressed: { opacity: 0.75 },
  grid: { position: 'relative', marginTop: Spacing.xs },
  hourRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: HOUR,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  hourPressed: { backgroundColor: Colors.blueMist },
  hourLabel: { width: LABEL_WIDTH, marginTop: -9 },
  hourLine: { flex: 1, height: 1, backgroundColor: Colors.line },
  lane: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: LABEL_WIDTH,
    right: 0,
  },
  event: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: 1.5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    overflow: 'hidden',
    marginTop: 1,
  },
  eventRough: { borderStyle: 'dashed' },
  ghost: {
    backgroundColor: Colors.surfaceHigh,
    borderColor: Colors.ink,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  eventDone: { opacity: 0.5 },
  eventTitle: { fontWeight: '600' },
  eventTime: { opacity: 0.8 },
  now: {
    position: 'absolute',
    left: LABEL_WIDTH - 5,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nowDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.orange,
  },
  nowLine: { flex: 1, height: 2, backgroundColor: Colors.orange },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.card,
    borderTopRightRadius: Radius.card,
    paddingTop: Spacing.lg,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
  },
  sheetInner: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.md },
  pickList: { maxHeight: 360 },
  pickListInner: { gap: 4 },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: 14,
    backgroundColor: Colors.surfaceHigh,
  },
  editorHead: { gap: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperLabel: { width: 64 },
  stepperValue: { flex: 1, textAlign: 'center' },
  step: {
    height: 38,
    minWidth: 44,
    paddingHorizontal: 8,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  durations: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  duration: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  durationActive: { backgroundColor: Colors.blue },
  actions: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  action: { flex: 1 },
});
