import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { EventSheet, type EventDraft } from '@/features/calendar/event-sheet';
import { EventsStore, dayDiff, eventsOn, useEvents } from '@/features/calendar/events';
import { confirmAction } from '@/lib/confirm';
import { formatLongDay, formatRelativeDay, parseDayKey, startOfDay } from '@/lib/dates';

import { colorOf } from './categories';
import { DayDial, dialGeometry, type DialPress } from './day-dial';
import { colorOfItem, dayItems, formatSpan, plannable, quiet, rangeOf, titleOf, toArcs, type Item } from './day-items';
import { dayPage, formatMinutes, formatTimeRange, isTimed, sortByTime, type Block, type Note } from './model';
import { allowReminders } from './reminders';
import { NotesStore, getDayPage } from './store';

const STEP = 15;
const DURATIONS = [15, 30, 45, 60, 90, 120, 180];
/** The hours offered when the start time is tapped. */
const HOURS = Array.from({ length: 17 }, (_, i) => i + 7);
/** How long a new event dropped on the dial is, before the sheet sets its length. */
const NEW_LENGTH = 60;
/** Holding a task's chip this long picks it up to drop on the dial. */
const CHIP_HOLD_MS = 250;
/** The dragged chip is drawn this far above the finger, so the finger doesn't cover it. */
const CHIP_LIFT = 52;
/** From this card width the dial and the day's list sit side by side (tablets, landscape). */
const WIDE = 640;
const MAX_DIAL = 420;


/** "HH:MM" for the event sheet; 1440 is written as the last minute of the day. */
const toTime = (minutes: number) => {
  const m = Math.min(23 * 60 + 59, Math.max(0, minutes));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

function useNowMinutes(active: boolean): number {
  const read = () => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    if (!active) return;
    // At once too: the last reading is old after another day, or after the background.
    const tick = () => setNow(read());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && tick());
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      sub.remove();
    };
  }, [active]);
  return now;
}

/** `fromHour`: opened from an empty hour of the dial, which then wins over the task's old time. */
type Editing = { blockId: string | null; start: number; fromHour?: boolean };
/** The new event while it is held on the dial (`drawing`) and while the sheet names it (`naming`). */
type Ghost = { start: number; end: number; mode: 'drawing' | 'naming' };

/**
 * Napirend: the whole day on one 24-hour dial, with the day's list beside it.
 * Today the middle counts down to what comes next. Hold the ring to drop a new
 * event and slide it round to its start; let go to name it and set how long it is.
 * Tap an arc (or a row) to change it; tap an empty part of the ring to plan a task
 * there, or hold a task's chip and drop it on the dial. Events can be muted: they
 * fade and the countdown skips them.
 */
export function DayTimeline({ notes, day, isToday }: { notes: Note[]; day: string; isToday: boolean }) {
  const blocks = dayPage(notes, day)?.blocks ?? [];
  const tasks = plannable(blocks);
  const timed = tasks.filter(isTimed);
  const unplanned = tasks.filter((b) => !isTimed(b) && !b.done);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const [width, setWidth] = useState(0);
  const now = useNowMinutes(isToday);
  const allEvents = useEvents();
  const allDayEvents = eventsOn(allEvents, day).filter((e) => e.allDay);
  const items = dayItems(notes, allEvents, day);
  const arcs = toArcs(items);

  const wide = width >= WIDE;
  const dialSize = Math.max(220, Math.min(MAX_DIAL, wide ? width * 0.52 : width));

  const openItem = (item: Item) => {
    if (item.kind === 'event') setEventDraft({ event: item.event });
    else setEditing({ blockId: item.block.id, start: item.start });
  };

  const closeEventSheet = () => {
    setEventDraft(null);
    setGhost(null);
  };

  // Holding the ring: a one-hour event follows the finger round the dial.
  const placeGhost = (minute: number) => {
    const start = Math.min(1440 - STEP, minute);
    return { start, end: Math.min(1440, start + NEW_LENGTH) };
  };
  const drawStart = (minute: number) => {
    setGhost({ ...placeGhost(minute), mode: 'drawing' });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };
  const drawMove = (minute: number) => {
    setGhost({ ...placeGhost(minute), mode: 'drawing' });
    Haptics.selectionAsync();
  };
  const ghostNow = useRef<Ghost | null>(null);
  useEffect(() => {
    ghostNow.current = ghost;
  }, [ghost]);
  const drawEnd = () => {
    const current = ghostNow.current;
    if (!current) return;
    setGhost({ ...current, mode: 'naming' });
    setEventDraft({ range: { start: day, end: day }, times: { start: toTime(current.start), end: toTime(current.end) } });
  };

  const press = ({ minute, arcId }: DialPress) => {
    const item = arcId ? items.find((i) => i.id === arcId) : undefined;
    if (item) {
      openItem(item);
      return;
    }
    if (tasks.length === 0) return;
    setEditing({ blockId: null, start: Math.floor(minute / 30) * 30, fromHour: true });
  };

  // Dragging a task's chip onto the dial.
  const dialRef = useRef<ComponentRef<typeof View>>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const [dragged, setDragged] = useState<Block | null>(null);
  // The gesture's callbacks can be from an older render: the drag reads the chip from here.
  const draggedNow = useRef<Block | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const drag: ChipDrag = {
    x: useSharedValue(0),
    y: useSharedValue(0),
    hover: useSharedValue(-1),
    card: useSharedValue<CardSpot>({ x: 0, y: 0, ready: false }),
    dial: useSharedValue<DialSpot>({ cx: 0, cy: 0, r0: 0, r1: 0, ready: false }),
    begin: (blockId: string) => {
      const block = tasks.find((b) => b.id === blockId);
      if (!block) return;
      drag.card.set({ x: 0, y: 0, ready: false });
      drag.dial.set({ cx: 0, cy: 0, r0: 0, r1: 0, ready: false });
      cardRef.current?.measure((_x, _y, _w, _h, pageX, pageY) => drag.card.set({ x: pageX, y: pageY, ready: true }));
      dialRef.current?.measure((_x, _y, w, _h, pageX, pageY) => {
        const g = dialGeometry(w);
        drag.dial.set({ cx: pageX + g.cx, cy: pageY + g.cy, r0: g.r0, r1: g.r1 + g.pad, ready: true });
      });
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

  const dropping =
    dragged && dropAt !== null
      ? {
          start: dropAt,
          end: Math.min(1440, dropAt + (typeof dragged.end === 'number' && typeof dragged.start === 'number' ? dragged.end - dragged.start : NEW_LENGTH)),
          color: colorOf(dragged.color) ?? Colors.blue,
        }
      : null;
  const shownGhost = dropping ?? ghost;

  const centerText = dropping ? (
    <DialCenter label="kezdés" value={formatMinutes(dropping.start)} title={dragged?.text ?? ''} />
  ) : ghost ? (
    <DialCenter label="kezdés" value={formatMinutes(ghost.start)} title="Új esemény" />
  ) : isToday ? (
    <NextUp items={items} day={day} now={now} />
  ) : (
    <DayName day={day} count={items.length} />
  );

  return (
    <View
      ref={cardRef}
      collapsable={false}
      style={styles.card}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width - styles.card.padding * 2)}>
      <View style={styles.titleRow}>
        <AppText variant="heading">Napirend</AppText>
        {items.length > 0 && (
          <AppText variant="small" color="inkMuted">
            {items.length} a napban
          </AppText>
        )}
      </View>

      {unplanned.length > 0 && (
        <View style={styles.pending}>
          <AppText variant="small" color="inkMuted">
            Húzz egy feladatot a körre, vagy koppints rá, és add meg, mikor csinálod:
          </AppText>
          <View style={styles.chips}>
            {unplanned.map((b) => (
              <DraggableChip
                key={b.id}
                block={b}
                drag={drag}
                hidden={dragged?.id === b.id}
                onPress={() => setEditing({ blockId: b.id, start: defaultStart(timed, isToday ? now : null) })}
              />
            ))}
          </View>
        </View>
      )}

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
                {event.title || 'Esemény'} · egész nap
              </AppText>
            </Pressable>
          ))}
        </View>
      )}

      {width > 0 && (
        <View style={[styles.body, wide && styles.bodyWide]}>
          <View style={styles.dialWrap}>
            <DayDial
              size={dialSize}
              arcs={arcs}
              ghost={shownGhost}
              now={isToday ? now : null}
              center={centerText}
              viewRef={dialRef}
              onPress={press}
              onDrawStart={drawStart}
              onDrawMove={drawMove}
              onDrawEnd={drawEnd}
            />
          </View>
          <View style={[styles.agenda, wide && styles.agendaWide]}>
            {items.length === 0 ? (
              <AppText variant="small" color="inkMuted" style={styles.hint}>
                Tartsd lenyomva a kört egy új eseményhez, és húzd körbe a kezdéséig. Elengedve megadhatod a nevét és a hosszát.
              </AppText>
            ) : (
              items.map((item) => (
                <AgendaRow key={item.id} item={item} now={isToday ? now : null} onPress={() => openItem(item)} />
              ))
            )}
          </View>
        </View>
      )}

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

/** The middle of the dial: a small label, a big value, and a name under them. */
function DialCenter({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <>
      <AppText variant="small" color="inkMuted" numberOfLines={1}>
        {label}
      </AppText>
      <AppText variant="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.centerValue}>
        {value}
      </AppText>
      {title ? (
        <AppText variant="bodyStrong" numberOfLines={2} style={styles.centerTitle}>
          {title}
        </AppText>
      ) : null}
    </>
  );
}

/** Today: what is on now and how long it still lasts, or how long until the next thing. */
function NextUp({ items, day, now }: { items: Item[]; day: string; now: number }) {
  const live = items.filter((i) => !quiet(i));
  const current = live.filter((i) => i.start <= now && now < i.end).sort((a, b) => a.end - b.end)[0];
  const next = live.filter((i) => i.start > now).sort((a, b) => a.start - b.start)[0];
  if (current) return <DialCenter label="még tart" value={formatSpan(endFrom(current, day) - now)} title={titleOf(current)} />;
  if (next) return <DialCenter label="kezdésig" value={formatSpan(next.start - now)} title={titleOf(next)} />;
  return <DialCenter label={items.length > 0 ? 'mára ennyi volt' : 'most'} value={formatMinutes(now)} title={items.length > 0 ? undefined : 'Szabad a nap'} />;
}

/** The minute it ends, counted from `day`'s midnight: an event may run into later days. */
function endFrom(item: Item, day: string): number {
  if (item.kind !== 'event' || item.event.end <= day || !item.event.endTime) return item.end;
  const [h, m] = item.event.endTime.split(':').map(Number);
  return dayDiff(day, item.event.end) * 1440 + h * 60 + m;
}

/** Another day: how far away it is, its weekday, and its date. */
function DayName({ day, count }: { day: string; count: number }) {
  const date = parseDayKey(day);
  const diff = Math.round((date.getTime() - startOfDay(new Date()).getTime()) / 86_400_000);
  const label = diff === 1 ? 'holnap' : diff === -1 ? 'tegnap' : diff > 0 ? `${diff} nap múlva` : `${-diff} napja`;
  const [weekday, monthDay] = formatLongDay(date).split(', ');
  const title = count > 0 ? `${monthDay} · ${count} dolog` : monthDay;
  return <DialCenter label={label} value={weekday.charAt(0).toUpperCase() + weekday.slice(1)} title={title} />;
}

/** One line of the day's list: start, colour, name, from–to, and a mute switch on events. */
function AgendaRow({ item, now, onPress }: { item: Item; now: number | null; onPress(): void }) {
  const tint = colorOfItem(item);
  const faint = quiet(item);
  const rough = item.kind === 'task' && typeof item.block.end !== 'number';
  const live = now !== null && item.start <= now && now < item.end && !faint;
  const past = now !== null && item.end <= now;
  const detail = rough && item.kind === 'task' ? formatTimeRange(item.block) : `${rangeOf(item.start, item.end)} · ${formatSpan(item.end - item.start)}`;
  return (
    <View style={[styles.row, live && styles.rowLive]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${titleOf(item)}, ${detail}${faint && item.kind === 'event' ? ', némítva' : ''}`}
        onPress={onPress}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
        <AppText variant="bodyStrong" color={past || faint ? 'inkMuted' : 'ink'} style={styles.rowTime}>
          {formatMinutes(item.start)}
        </AppText>
        <View style={[styles.rowBar, { backgroundColor: tint }, (faint || rough) && styles.rowBarFaint]} />
        <View style={styles.flex}>
          <AppText
            variant="bodyStrong"
            numberOfLines={1}
            color={faint ? 'inkMuted' : 'ink'}
            style={item.kind === 'task' && item.block.done && styles.doneText}>
            {titleOf(item)}
          </AppText>
          <AppText variant="small" color="inkMuted" numberOfLines={1}>
            {live ? `most · ${detail}` : detail}
            {item.kind === 'task' && item.block.remind ? ' · értesít' : ''}
          </AppText>
        </View>
      </Pressable>
      {item.kind === 'event' && (
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel="Némítás"
          accessibilityState={{ checked: item.event.muted === true }}
          hitSlop={6}
          onPress={() => {
            EventsStore.update(item.event.id, { muted: !item.event.muted });
            Haptics.selectionAsync();
          }}
          style={({ pressed }) => [styles.mute, item.event.muted && styles.muteOn, pressed && styles.pressed]}>
          <Svg width={18} height={18} viewBox="0 0 18 18">
            <Path d="M3 7 H6 L10 3.5 V14.5 L6 11 H3 Z" fill={item.event.muted ? Colors.ink : Colors.inkMuted} />
            {item.event.muted ? (
              <Path d="M12.5 7 L16 10.5 M16 7 L12.5 10.5" stroke={Colors.ink} strokeWidth={1.8} strokeLinecap="round" />
            ) : (
              <Path d="M12.5 6.5 Q14.5 9 12.5 11.5" stroke={Colors.inkMuted} strokeWidth={1.8} strokeLinecap="round" fill="none" />
            )}
          </Svg>
        </Pressable>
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
/** The dial on screen: its centre and the ring's inner and outer radius. */
type DialSpot = { cx: number; cy: number; r0: number; r1: number; ready: boolean };

/** A task chip's drag onto the dial: finger position (screen), and where the card and dial are. */
type ChipDrag = {
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** The minute under the chip on the dial, -1 when it isn't over the ring. */
  hover: SharedValue<number>;
  card: SharedValue<CardSpot>;
  dial: SharedValue<DialSpot>;
  begin(blockId: string): void;
  hoverAt(minute: number): void;
  drop(minute: number): void;
};

/** An unplanned task: tap to plan it in the sheet, or hold and drag it onto the dial. */
function DraggableChip({ block, drag, hidden, onPress }: { block: Block; drag: ChipDrag; hidden: boolean; onPress(): void }) {
  const { x, y, hover, dial, begin, hoverAt, drop } = drag;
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
      const d = dial.get();
      let minute = -1;
      // The chip (drawn above the finger) is what lands on the ring.
      const px = e.absoluteX;
      const py = e.absoluteY - CHIP_LIFT;
      if (d.ready) {
        const dx = px - d.cx;
        const dy = py - d.cy;
        const radius = Math.sqrt(dx * dx + dy * dy);
        if (radius >= d.r0 * 0.6 && radius <= d.r1 + 12) {
          const angle = Math.atan2(dx, -dy);
          const raw = ((angle + Math.PI) / (Math.PI * 2)) * 1440;
          minute = Math.min(1440 - STEP, (Math.round(raw / STEP) * STEP) % 1440);
        }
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
          accessibilityHint="Tartsd lenyomva, és húzd a körre"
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

/** Where a newly planned task starts: after the last planned one, or the next full hour today. */
function defaultStart(timed: Block[], now: number | null): number {
  const after = Math.max(0, ...timed.map((b) => (typeof b.end === 'number' ? b.end : (b.start ?? 0) + 60)));
  const base = timed.length > 0 ? after : now !== null ? Math.ceil((now + 1) / 60) * 60 : 9 * 60;
  return Math.min(23 * 60, Math.max(timed.length > 0 ? 0 : 8 * 60, Math.ceil(base / STEP) * STEP));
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
            <TimeEditor key={block.id} block={block} initialStart={editing.start} fromHour={editing.fromHour} onSave={onSave} onClose={onClose} />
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
  fromHour = false,
  onSave,
  onClose,
}: {
  block: Block;
  initialStart: number;
  fromHour?: boolean;
  onSave(blockId: string, change: Pick<Block, 'start' | 'end' | 'remind'>): void;
  onClose(): void;
}) {
  const wasTimed = isTimed(block);
  const [start, setStart] = useState(() => clamp(wasTimed && !fromHour ? (block.start ?? initialStart) : initialStart, 0, 1440 - STEP));
  // null: only roughly when ("kb."), no end.
  const [length, setLength] = useState<number | null>(() =>
    wasTimed ? (typeof block.end === 'number' ? Math.max(STEP, block.end - (block.start ?? 0)) : null) : 60,
  );
  const end = length === null ? null : Math.min(1440, start + length);
  const [remind, setRemind] = useState(block.remind === true);
  const [pickingHour, setPickingHour] = useState(false);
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

      <Stepper label="Kezdés" value={formatMinutes(start)} onShift={shiftStart} onPressValue={() => setPickingHour(!pickingHour)} />

      {pickingHour && (
        <View style={styles.durations}>
          {HOURS.map((h) => (
            <DurationChip
              key={h}
              label={`${h}:00`}
              active={start === h * 60}
              onPress={() => {
                setStart(h * 60);
                setPickingHour(false);
              }}
            />
          ))}
        </View>
      )}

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

function Stepper({ label, value, onShift, onPressValue }: { label: string; value: string; onShift(delta: number): void; onPressValue?(): void }) {
  return (
    <View style={styles.stepper}>
      <AppText variant="bodyStrong" style={styles.stepperLabel}>
        {label}
      </AppText>
      <StepButton label="−1 ó" onPress={() => onShift(-60)} />
      <StepButton label="−15" onPress={() => onShift(-STEP)} />
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} disabled={!onPressValue} onPress={onPressValue} hitSlop={8}>
        <AppText variant="heading" color={onPressValue ? 'blue' : 'ink'} style={styles.stepperValue}>
          {value}
        </AppText>
      </Pressable>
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


const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xs,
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
  body: { gap: Spacing.md },
  bodyWide: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.lg },
  dialWrap: { alignItems: 'center' },
  centerValue: { textAlign: 'center' },
  centerTitle: { textAlign: 'center' },
  agenda: { gap: 2 },
  agendaWide: { flex: 1, paddingTop: Spacing.sm },
  hint: { textAlign: 'center', paddingHorizontal: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, paddingRight: Spacing.xs },
  rowLive: { backgroundColor: Colors.blueMist },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingHorizontal: Spacing.sm },
  rowTime: { width: 48, fontVariant: ['tabular-nums'] },
  rowBar: { width: 4, alignSelf: 'stretch', marginVertical: 8, borderRadius: 2 },
  rowBarFaint: { opacity: 0.4 },
  mute: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  muteOn: { backgroundColor: Colors.surfaceHigh },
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
