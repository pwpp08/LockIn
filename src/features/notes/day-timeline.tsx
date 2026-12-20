import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { EventSheet, type EventDraft } from '@/features/calendar/event-sheet';
import { eventsOn, useEvents, type CalendarEvent } from '@/features/calendar/events';
import { confirmAction } from '@/lib/confirm';
import { formatRelativeDay, parseDayKey } from '@/lib/dates';

import { colorOf } from './categories';
import { dayPage, formatMinutes, formatTimeRange, indentOf, isTask, isTimed, sortByTime, type Block, type Note } from './model';
import { allowReminders } from './reminders';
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
/** Holding a task's chip this long picks it up to drop on an hour. */
const CHIP_HOLD_MS = 250;
/** The dragged chip is drawn this far above the finger, so the finger doesn't cover it. */
const CHIP_LIFT = 52;
/** Touch area of the resize dots on the new event's edges. */
const DOT_HIT = 32;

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
/**
 * The new event drawn by holding the timeline, in minutes. `drawing` while the
 * fingers are down; `adjusting` after they lift, with dots to resize it and a tick
 * to accept it; `naming` while the sheet asks for its name and category.
 */
type Ghost = { start: number; end: number; mode: 'drawing' | 'adjusting' | 'naming' };
type Edge = 'top' | 'bottom' | 'move';

/**
 * The day split into hours, below the day's list. Tap a task (or an empty hour)
 * to plan when it happens: from–to, or just roughly when; or hold a task's chip and
 * drop it on an hour. Planned tasks also put the checklist above in their time
 * order. Holding the timeline draws a new event where the finger is (two fingers:
 * as tall as the gap between them); it can then be resized by its dots and is
 * named after the tick. The day's calendar events show here too.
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
  const cardRef = useRef<ComponentRef<typeof View>>(null);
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

  const firstMinute = useSharedValue(firstHour * 60);
  useEffect(() => {
    firstMinute.set(firstHour * 60);
  }, [firstHour, firstMinute]);
  const lastSent = useSharedValue(-1);
  // Two fingers: the pinch reports how far apart they are, relative to the hold's start.
  const twoFingerHold = useSharedValue(false);
  const baseSpan = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const scaleAtStart = useSharedValue(1);
  const lastSpan = useSharedValue('');

  /** The hold began: one finger puts a 1-hour event where it is, two fingers span from one to the other. */
  const startHold = (minute: number) => {
    const top = gridTop.current;
    const ys = fingers.current;
    const twoFingers = ys.length >= 2 && top !== null;
    let next: { start: number; end: number };
    if (twoFingers) {
      const minuteAt = (pageY: number) => firstHour * 60 + ((pageY - top) / HOUR) * 60;
      const snap = (m: number) => Math.round(m / STEP) * STEP;
      next = clampGhost(snap(minuteAt(Math.min(...ys))), snap(minuteAt(Math.max(...ys))));
      baseSpan.set(Math.max(...ys) - Math.min(...ys));
      scaleAtStart.set(pinchScale.get() || 1);
      lastSpan.set('');
    } else {
      next = clampGhost(minute, minute + NEW_LENGTH);
    }
    twoFingerHold.set(twoFingers);
    held.current = { ...next, twoFingers };
    setGhost({ ...next, mode: 'drawing' });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };
  /** One finger moved while holding: the event follows it. */
  const moveHold = (minute: number) => {
    const current = held.current;
    if (!current || current.twoFingers) return;
    const next = clampGhost(minute, minute + (current.end - current.start));
    if (next.start === current.start) return;
    held.current = { ...current, ...next };
    setGhost({ ...next, mode: 'drawing' });
    Haptics.selectionAsync();
  };
  /** Two fingers moved apart or together: the event is as tall as the gap between them. */
  const spanHold = (start: number, end: number) => {
    const current = held.current;
    if (!current || !current.twoFingers) return;
    const next = clampGhost(start, end);
    if (next.start === current.start && next.end === current.end) return;
    held.current = { ...current, ...next };
    setGhost({ ...next, mode: 'drawing' });
    Haptics.selectionAsync();
  };
  /** The fingers lifted: the event waits, resizable, for the tick. */
  const endHold = () => {
    const current = held.current;
    held.current = null;
    twoFingerHold.set(false);
    if (!current) return;
    setGhost({ start: current.start, end: current.end, mode: 'adjusting' });
  };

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

  const pinch = usePinchGesture({
    onBegin: () => {
      'worklet';
      pinchScale.set(1);
    },
    onUpdate: (e) => {
      'worklet';
      pinchScale.set(e.scale);
      if (!twoFingerHold.get()) return;
      const span = (baseSpan.get() * e.scale) / scaleAtStart.get();
      const toMinute = (py: number) => Math.round((firstMinute.get() + (py / HOUR) * 60) / STEP) * STEP;
      const start = toMinute(e.focalY - span / 2);
      const end = toMinute(e.focalY + span / 2);
      const key = `${start}-${end}`;
      if (key === lastSpan.get()) return;
      lastSpan.set(key);
      scheduleOnRN(spanHold, start, end);
    },
  });

  const holdOrPinch = useSimultaneousGestures(hold, pinch);

  // Resizing (or moving) the waiting event: the change is counted from where it was when the drag began.
  const resizeFrom = useRef<Ghost | null>(null);
  const ghostNow = useRef<Ghost | null>(null);
  useEffect(() => {
    ghostNow.current = ghost;
  }, [ghost]);
  const beginResize = () => {
    resizeFrom.current = ghostNow.current;
  };
  const resize = (edge: Edge, delta: number) => {
    const from = resizeFrom.current;
    if (!from) return;
    const lo = firstHour * 60;
    const hi = lastHour * 60;
    let next: { start: number; end: number };
    if (edge === 'top') next = { start: clamp(from.start + delta, lo, from.end - STEP), end: from.end };
    else if (edge === 'bottom') next = { start: from.start, end: clamp(from.end + delta, from.start + STEP, hi) };
    else {
      const length = from.end - from.start;
      const start = clamp(from.start + delta, lo, hi - length);
      next = { start, end: start + length };
    }
    setGhost({ ...next, mode: 'adjusting' });
    Haptics.selectionAsync();
  };
  const acceptGhost = () => {
    if (!ghost) return;
    setGhost({ ...ghost, mode: 'naming' });
    setEventDraft({
      range: { start: day, end: day },
      times: { start: toTime(ghost.start), end: toTime(ghost.end) },
    });
  };

  // Dragging a task's chip onto an hour.
  const [dragged, setDragged] = useState<Block | null>(null);
  // The gesture's callbacks can be from an older render: the drag reads the chip from here.
  const draggedNow = useRef<Block | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const drag: ChipDrag = {
    x: useSharedValue(0),
    y: useSharedValue(0),
    hover: useSharedValue(-1),
    card: useSharedValue<CardSpot>({ x: 0, y: 0, ready: false }),
    grid: useSharedValue<GridSpot>({ x: 0, y: 0, width: 0, height: 0, ready: false }),
    firstMinute,
    lastMinute: lastHour * 60,
    begin: (blockId: string) => {
      const block = tasks.find((b) => b.id === blockId);
      if (!block) return;
      drag.card.set({ x: 0, y: 0, ready: false });
      drag.grid.set({ x: 0, y: 0, width: 0, height: 0, ready: false });
      cardRef.current?.measure((_x, _y, _w, _h, pageX, pageY) => drag.card.set({ x: pageX, y: pageY, ready: true }));
      gridRef.current?.measure((_x, _y, width, height, pageX, pageY) => drag.grid.set({ x: pageX, y: pageY, width, height, ready: true }));
      draggedNow.current = block;
      setDragged(block);
      setGhost(null);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    hoverAt: (minute: number) => {
      setDropAt(minute < 0 ? null : minute);
      if (minute >= 0) Haptics.selectionAsync();
    },
    drop: (minute: number) => {
      const block = draggedNow.current;
      draggedNow.current = null;
      setDragged(null);
      setDropAt(null);
      if (!block || minute < 0) return;
      const length = typeof block.end === 'number' && typeof block.start === 'number' ? block.end - block.start : NEW_LENGTH;
      const start = clamp(minute, 0, 1440 - STEP);
      const end = Math.min(1440, start + length);
      plan(block.id, { start, end });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      offerReminder(day, block.id, block.text, start);
    },
  };

  const floating = useAnimatedStyle(() => {
    const card = drag.card.get();
    return {
      opacity: card.ready ? 1 : 0,
      transform: [{ translateX: drag.x.get() - card.x - 24 }, { translateY: drag.y.get() - card.y - CHIP_LIFT }, { scale: 1.06 }],
    };
  });

  /** Plans one task without closing anything. */
  const plan = (blockId: string, change: Pick<Block, 'start' | 'end' | 'remind'>) => {
    const current = getDayPage(day)?.blocks ?? [];
    NotesStore.setDayBlocks(day, sortByTime(current.map((b) => (b.id === blockId ? { ...b, ...change } : b))));
  };
  const save = (blockId: string, change: Pick<Block, 'start' | 'end' | 'remind'>) => {
    plan(blockId, change);
    setEditing(null);
  };

  const dropped = dragged && dropAt !== null ? { start: dropAt, end: Math.min(1440, dropAt + NEW_LENGTH) } : null;

  return (
    <View ref={cardRef} collapsable={false} style={styles.card}>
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
            Húzz egy feladatot az idővonalra, vagy koppints rá, és add meg, mikor csinálod:
          </AppText>
          <View style={styles.chips}>
            {unplanned.map((b) => (
              <DraggableChip
                key={b.id}
                block={b}
                drag={drag}
                hidden={dragged?.id === b.id}
                onPress={() =>
                  setEditing({
                    blockId: b.id,
                    start: defaultStart(timed, isToday ? now : null),
                  })
                }
              />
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

      <GestureDetector gesture={holdOrPinch}>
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
              disabled={tasks.length === 0 && ghost?.mode !== 'adjusting'}
              onPress={(e) => {
                // A tap beside the waiting new event lets it go.
                if (ghost?.mode === 'adjusting') {
                  setGhost(null);
                  return;
                }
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
                  accessibilityLabel={`${block.text}, ${formatTimeRange(block)}${block.remind ? ', emlékeztetővel' : ''}`}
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
                      {block.remind ? ' · értesít' : ''}
                    </AppText>
                  )}
                </Pressable>
              );
            })}

            {dropped && dragged && (
              <View
                pointerEvents="none"
                style={[
                  styles.event,
                  styles.ghost,
                  {
                    top: y(dropped.start),
                    height: Math.max(MIN_HEIGHT, y(dropped.end) - y(dropped.start) - 2),
                    left: 0,
                    width: '100%',
                    borderColor: colorOf(dragged.color) ?? Colors.blue,
                  },
                ]}>
                <AppText variant="small" numberOfLines={1} style={styles.eventTitle}>
                  {dragged.text}
                </AppText>
                <AppText variant="small" color="inkMuted" numberOfLines={1}>
                  {`${formatMinutes(dropped.start)}–${dropped.end >= 1440 ? '24:00' : formatMinutes(dropped.end)}`}
                </AppText>
              </View>
            )}

            {ghost && (
              <GhostEvent
                ghost={ghost}
                top={y(ghost.start)}
                height={Math.max(MIN_HEIGHT, y(ghost.end) - y(ghost.start) - 2)}
                onBeginResize={beginResize}
                onResize={resize}
                onAccept={acceptGhost}
                onCancel={() => setGhost(null)}
              />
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

      {dragged && (
        <Animated.View pointerEvents="none" style={[styles.chip, styles.floatingChip, floating]}>
          <View style={[styles.chipDot, { backgroundColor: colorOf(dragged.color) ?? Colors.blue }]} />
          <AppText variant="small" numberOfLines={1} style={styles.chipText}>
            {dragged.text}
          </AppText>
        </Animated.View>
      )}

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

/** Asks, after a task was dropped on an hour, whether to send a notification when it starts. */
function offerReminder(day: string, blockId: string, text: string, start: number) {
  if (Platform.OS === 'web') return;
  const at = parseDayKey(day);
  at.setHours(0, start, 0, 0);
  if (at.getTime() <= Date.now()) return;
  confirmAction(
    'Szóljunk, amikor kezdődik?',
    `${text.trim()}: ${formatRelativeDay(day)} ${formatMinutes(start)}-kor értesítést kapsz.`,
    'Igen, szólj',
    async () => {
      if (await allowReminders()) {
        setRemind(day, blockId, true);
        return;
      }
      confirmAction(
        'Az értesítések ki vannak kapcsolva',
        'Kapcsold be a LockIn értesítéseit a telefon beállításaiban, hogy szólhassunk.',
        'Beállítások',
        () => Linking.openSettings(),
        { noLabel: 'Most nem', tone: 'accent' },
      );
    },
    { noLabel: 'Nem kell', tone: 'accent' },
  );
}

function setRemind(day: string, blockId: string, remind: boolean) {
  const current = getDayPage(day)?.blocks ?? [];
  NotesStore.setDayBlocks(day, current.map((b) => (b.id === blockId ? { ...b, remind } : b)));
}

type CardSpot = { x: number; y: number; ready: boolean };
type GridSpot = { x: number; y: number; width: number; height: number; ready: boolean };

/** A task chip's drag onto the timeline: finger position (screen), and where the card and grid are. */
type ChipDrag = {
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** The minute under the finger on the timeline, -1 when it isn't over it. */
  hover: SharedValue<number>;
  card: SharedValue<CardSpot>;
  grid: SharedValue<GridSpot>;
  firstMinute: SharedValue<number>;
  lastMinute: number;
  begin(blockId: string): void;
  hoverAt(minute: number): void;
  drop(minute: number): void;
};

/** An unplanned task: tap to plan it in the sheet, or hold and drag it onto an hour. */
function DraggableChip({ block, drag, hidden, onPress }: { block: Block; drag: ChipDrag; hidden: boolean; onPress(): void }) {
  const { x, y, hover, grid, firstMinute, lastMinute, begin, hoverAt, drop } = drag;
  const blockId = block.id;
  const pan = usePanGesture({
    activateAfterLongPress: CHIP_HOLD_MS,
    onActivate: (e) => {
      'worklet';
      x.set(e.absoluteX);
      y.set(e.absoluteY);
      hover.set(-1);
      scheduleOnRN(begin, blockId);
    },
    onUpdate: (e) => {
      'worklet';
      x.set(e.absoluteX);
      y.set(e.absoluteY);
      const g = grid.get();
      let minute = -1;
      // The chip's top edge (drawn above the finger) marks the start.
      const at = e.absoluteY - CHIP_LIFT;
      if (g.ready && e.absoluteX >= g.x && e.absoluteX <= g.x + g.width && at >= g.y - HOUR / 4 && at <= g.y + g.height) {
        const m = Math.round((firstMinute.get() + ((at - g.y) / HOUR) * 60) / STEP) * STEP;
        minute = Math.max(firstMinute.get(), Math.min(lastMinute - STEP, m));
      }
      if (minute === hover.get()) return;
      hover.set(minute);
      scheduleOnRN(hoverAt, minute);
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(drop, hover.get());
      hover.set(-1);
    },
  });

  return (
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={[styles.chipWrap, hidden && styles.chipHidden]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${block.text} beosztása`}
          accessibilityHint="Tartsd lenyomva, és húzd az idővonalra"
          onPress={onPress}
          // Holding is for dragging: it must not also open the sheet on release.
          onLongPress={() => {}}
          delayLongPress={CHIP_HOLD_MS}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
          <View style={[styles.chipDot, { backgroundColor: colorOf(block.color) ?? Colors.blue }]} />
          <AppText variant="small" numberOfLines={1} style={[styles.chipText, block.done && styles.doneText]}>
            {block.text}
          </AppText>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

/**
 * The new event while it's drawn and after: once the fingers lift it gets a dot on
 * its top and bottom edge to resize it (drag the middle to move it), and a tick
 * that accepts the time and length and asks for the name and category.
 */
function GhostEvent({
  ghost,
  top,
  height,
  onBeginResize,
  onResize,
  onAccept,
  onCancel,
}: {
  ghost: Ghost;
  top: number;
  height: number;
  onBeginResize(): void;
  onResize(edge: Edge, delta: number): void;
  onAccept(): void;
  onCancel(): void;
}) {
  const adjusting = ghost.mode === 'adjusting';
  const range = `${formatMinutes(ghost.start)}–${ghost.end >= 1440 ? '24:00' : formatMinutes(ghost.end)}`;
  const body = (
    <View style={[styles.event, styles.ghost, adjusting && styles.ghostAdjusting, styles.ghostBody, { top, height }]}>
      <AppText variant="small" numberOfLines={1} style={styles.eventTitle}>
        Új esemény
      </AppText>
      {height > 34 && (
        <AppText variant="small" color="inkMuted" numberOfLines={1}>
          {range}
        </AppText>
      )}
    </View>
  );
  if (!adjusting) return <View pointerEvents="none" style={StyleSheet.absoluteFill}>{body}</View>;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <DragHandle edge="move" onBegin={onBeginResize} onDelta={onResize}>
        {body}
      </DragHandle>
      <DragHandle edge="top" onBegin={onBeginResize} onDelta={onResize}>
        <View accessibilityLabel="Kezdés húzása" style={[styles.dotHit, { top: top + 1 - DOT_HIT / 2 }]}>
          <View style={styles.dot} />
        </View>
      </DragHandle>
      <DragHandle edge="bottom" onBegin={onBeginResize} onDelta={onResize}>
        <View accessibilityLabel="Vége húzása" style={[styles.dotHit, { top: top + 1 + height - DOT_HIT / 2 }]}>
          <View style={styles.dot} />
        </View>
      </DragHandle>
      <View style={[styles.ghostActions, { top: top + height + 10 }]}>
        {height <= 34 && (
          <AppText variant="small" color="inkMuted" style={styles.ghostRange}>
            {range}
          </AppText>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel="Elvetés" hitSlop={6} onPress={onCancel} style={({ pressed }) => [styles.roundButton, pressed && styles.pressed]}>
          <Svg width={14} height={14} viewBox="0 0 14 14">
            <Path d="M3 3 L11 11 M11 3 L3 11" stroke={Colors.ink} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Rendben, ${range}`}
          hitSlop={6}
          onPress={onAccept}
          style={({ pressed }) => [styles.roundButton, styles.tickButton, pressed && styles.pressed]}>
          <Svg width={18} height={18} viewBox="0 0 18 18">
            <Path d="M3.5 9.5 L7.5 13.5 L14.5 5" stroke={Colors.onAccent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </Svg>
        </Pressable>
      </View>
    </View>
  );
}

/** Drags one edge of the waiting event (or all of it), in whole 15-minute steps. */
function DragHandle({ edge, onBegin, onDelta, children }: { edge: Edge; onBegin(): void; onDelta(edge: Edge, delta: number): void; children: ReactNode }) {
  const last = useSharedValue(0);
  const pan = usePanGesture({
    minDistance: 1,
    onActivate: () => {
      'worklet';
      last.set(0);
      scheduleOnRN(onBegin);
    },
    onUpdate: (e) => {
      'worklet';
      const delta = Math.round(((e.translationY / HOUR) * 60) / STEP) * STEP;
      if (delta === last.get()) return;
      last.set(delta);
      scheduleOnRN(onDelta, edge, delta);
    },
  });
  return (
    <GestureDetector gesture={pan} touchAction="none">
      {children}
    </GestureDetector>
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
  onSave(blockId: string, change: Pick<Block, 'start' | 'end' | 'remind'>): void;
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
  onSave(blockId: string, change: Pick<Block, 'start' | 'end' | 'remind'>): void;
  onClose(): void;
}) {
  const wasTimed = isTimed(block);
  const [start, setStart] = useState(() => clamp(wasTimed ? (block.start ?? initialStart) : initialStart, 0, 1440 - STEP));
  // null: only roughly when ("kb."), no end.
  const [length, setLength] = useState<number | null>(() =>
    wasTimed ? (typeof block.end === 'number' ? Math.max(STEP, block.end - (block.start ?? 0)) : null) : 60,
  );
  const end = length === null ? null : Math.min(1440, start + length);
  const [remind, setRemind] = useState(block.remind === true);
  const toggleRemind = async () => {
    if (remind) setRemind(false);
    else if (await allowReminders()) setRemind(true);
  };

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

      {Platform.OS !== 'web' && (
        <View style={styles.durations}>
          <DurationChip label={remind ? 'Értesítés a kezdéskor: be' : 'Értesítés a kezdéskor'} active={remind} onPress={toggleRemind} />
        </View>
      )}

      <View style={styles.actions}>
        {wasTimed && (
          <PillButton
            label="Kivétel"
            kind="outline"
            style={styles.action}
            onPress={() => onSave(block.id, { start: null, end: null, remind: false })}
          />
        )}
        {!wasTimed && <PillButton label="Mégse" kind="outline" style={styles.action} onPress={onClose} />}
        <PillButton label="Mentés" style={styles.action} onPress={() => onSave(block.id, { start, end, remind })} />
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
  chipWrap: { maxWidth: '100%' },
  chipHidden: { opacity: 0.3 },
  floatingChip: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 20,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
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
  ghostBody: { left: 0, width: '100%' },
  ghostAdjusting: { borderColor: Colors.olive },
  dotHit: {
    position: 'absolute',
    left: '50%',
    marginLeft: -DOT_HIT / 2,
    width: DOT_HIT,
    height: DOT_HIT,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.olive,
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  ghostActions: {
    position: 'absolute',
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    zIndex: 3,
  },
  ghostRange: { marginRight: Spacing.xs },
  roundButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceHigh,
  },
  tickButton: { backgroundColor: Colors.olive },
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
    backgroundColor: Colors.olive,
  },
  // The same green as the break segments on Időzítő.
  nowLine: { flex: 1, height: 2, backgroundColor: Colors.olive },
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
