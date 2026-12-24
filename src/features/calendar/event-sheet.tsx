import { useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors, MaxContentWidth, Radius, Spacing, Type } from '@/constants/theme';
import { PALETTE, colorKey, colorOf, useCategoryNames } from '@/features/notes/categories';
import { MiniDial } from '@/features/notes/day-dial';
import { dayItems, formatSpan, toArcs } from '@/features/notes/day-items';
import { hasContent, newBlock, sortByTime } from '@/features/notes/model';
import { NotesStore, getDayPage, useNotes } from '@/features/notes/store';
import { backIsDoneThen } from '@/lib/back-is-done';
import { addDays, dayKey, formatLongDay, parseDayKey } from '@/lib/dates';
import { offerUndo } from '@/lib/undo';

import { DayPickerSheet } from './day-picker';
import { EventsStore, nextEventColor, useEvents, type CalendarEvent } from './events';
import type { DayRange } from './month-grid';

/**
 * What the sheet opens on: new days chosen on the calendar (with times when they
 * were chosen on the day's timeline), or an event to change.
 */
export type EventDraft =
  | { range: DayRange; times?: { start: string; end: string }; event?: undefined }
  | { range?: undefined; times?: undefined; event: CalendarEvent };

type Kind = 'event' | 'task';

/**
 * The small sheet that makes an event (or a task) on the chosen days: a title,
 * event or task, a colour, all-day or times, and the start and end. Opened on an
 * existing event, it changes or deletes that one.
 */
export function EventSheet({ draft, onClose }: { draft: EventDraft | null; onClose(): void }) {
  return (
    <Modal visible={draft !== null} transparent animationType="fade" onRequestClose={backIsDoneThen(onClose)} statusBarTranslucent navigationBarTranslucent>
      {/* Remounts per draft, so each opening starts from that draft. */}
      {draft && <SheetBody key={draft.event ? draft.event.id : `${draft.range.start}-${draft.range.end}`} draft={draft} onClose={onClose} />}
    </Modal>
  );
}

function SheetBody({ draft, onClose }: { draft: EventDraft; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const names = useCategoryNames();
  const existing = draft.event;
  const [kind, setKind] = useState<Kind>('event');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [color, setColor] = useState(() => (existing ? colorKey(existing.color) : nextEventColor()));
  const [allDay, setAllDay] = useState(existing?.allDay ?? (draft.range ? draft.range.start !== draft.range.end : false));
  const [start, setStart] = useState(existing?.start ?? draft.range!.start);
  const [end, setEnd] = useState(existing?.end ?? draft.range!.end);
  const [startTime, setStartTime] = useState(existing?.startTime ?? draft.times?.start ?? '09:00');
  const [endTime, setEndTime] = useState(existing?.endTime ?? draft.times?.end ?? '10:00');
  const [picking, setPicking] = useState<'start' | 'end' | null>(null);
  const [editingTime, setEditingTime] = useState<'start' | 'end' | null>(null);

  const isTask = kind === 'task';
  // An event can't end before it starts: on one day, the end time follows the start.
  const endsBeforeStart = (isTask || (!allDay && start === end)) && endTime <= startTime;

  const save = () => {
    if (isTask) {
      // Pictures have no text of their own: hasContent keeps them.
      const blocks = getDayPage(start)?.blocks.filter(hasContent) ?? [];
      // Made on the timeline: the task is planned into the times chosen there.
      const planned = draft.times ? { start: toMinutes(startTime), end: toMinutes(endsBeforeStart ? addMinutes(startTime, 60) : endTime) } : {};
      NotesStore.setDayBlocks(start, sortByTime([...blocks, newBlock('task', { text: title.trim() || 'Új feladat', color, ...planned })]));
      onClose();
      return;
    }
    const fields = {
      title: title.trim(),
      start,
      end,
      allDay,
      startTime: allDay ? null : startTime,
      endTime: allDay ? null : endsBeforeStart ? addMinutes(startTime, 60) : endTime,
      color,
    };
    if (existing) EventsStore.update(existing.id, fields);
    else EventsStore.add(fields);
    onClose();
  };

  const pickDay = (day: string) => {
    if (picking === 'start') {
      setStart(day);
      if (end < day) setEnd(day);
    } else if (picking === 'end') {
      setEnd(day);
      if (start > day) setStart(day);
    }
    setPicking(null);
  };

  const shownEnd = endsBeforeStart ? addMinutes(startTime, 60) : endTime;
  const oneDay = isTask || start === end;

  // On one day, moving the start takes the end with it, so the length stays.
  const changeStart = (time: string) => {
    if (oneDay) setEndTime(addMinutes(time, Math.max(15, toMinutes(shownEnd) - toMinutes(startTime))));
    setStartTime(time);
  };
  // The end can't pass the start: an event stepped forward over midnight ends the next day.
  const changeEnd = (time: string, direction: 1 | -1) => {
    if (oneDay && time <= startTime) {
      if (!isTask && direction > 0 && time < shownEnd) {
        setEnd(dayKey(addDays(parseDayKey(end), 1)));
        setEndTime(time);
      } else setEndTime(addMinutes(startTime, 15));
      return;
    }
    setEndTime(time);
  };

  const categoryName = names[color]?.trim();

  return (
    <>
      <Pressable accessibilityLabel="Bezárás" style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding" style={[styles.avoider, { paddingTop: insets.top }]} pointerEvents="box-none">
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.inner}>
            <View style={styles.topRow}>
              <Pressable accessibilityRole="button" accessibilityLabel="Bezárás" onPress={onClose} hitSlop={8} style={styles.close}>
                <Svg width={20} height={20} viewBox="0 0 20 20">
                  <Path d="M4 4 L16 16 M16 4 L4 16" stroke={Colors.ink} strokeWidth={2.2} strokeLinecap="round" />
                </Svg>
              </Pressable>
              <View style={styles.flex} />
              {existing && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    EventsStore.remove(existing.id);
                    offerUndo('Esemény törölve', () => EventsStore.restore(existing));
                    onClose();
                  }}
                  style={[styles.pill, styles.deletePill]}>
                  <AppText variant="small" style={{ color: Colors.danger }}>
                    Törlés
                  </AppText>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" onPress={save} style={[styles.pill, styles.savePill]}>
                <AppText variant="bodyStrong" color="onAccent">
                  Mentés
                </AppText>
              </Pressable>
            </View>

            {/* Scrolls when the keyboard leaves too little room; the buttons above stay put. */}
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Cím hozzáadása"
              placeholderTextColor={Colors.inkMuted}
              autoFocus={!existing}
              returnKeyType="done"
              maxLength={80}
              style={[Type.heading, styles.title]}
            />

            {!existing && (
              <View style={styles.chips}>
                {(['event', 'task'] as const).map((k) => (
                  <Pressable
                    key={k}
                    accessibilityRole="button"
                    accessibilityState={{ selected: kind === k }}
                    onPress={() => setKind(k)}
                    style={[styles.chip, kind === k && styles.chipActive]}>
                    <AppText variant="small" color={kind === k ? 'onAccent' : 'ink'}>
                      {k === 'event' ? 'Esemény' : 'Feladat'}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            )}

            <View style={styles.colors}>
              {PALETTE.map((p) => (
                <Pressable
                  key={p.key}
                  accessibilityRole="button"
                  accessibilityLabel={names[p.key]?.trim() || p.key}
                  accessibilityState={{ selected: color === p.key }}
                  onPress={() => setColor(p.key)}
                  hitSlop={4}
                  style={[styles.swatchRing, color === p.key && { borderColor: p.color }]}>
                  <View style={[styles.swatch, { backgroundColor: p.color }]} />
                </Pressable>
              ))}
            </View>
            {categoryName ? (
              <AppText variant="small" style={{ color: colorOf(color) ?? Colors.inkMuted }}>
                {categoryName}
              </AppText>
            ) : null}

            <View style={styles.divider} />

            {isTask && draft.times ? (
              <>
                <DateRow
                  label="Kezdés"
                  day={start}
                  time={startTime}
                  timeOpen={editingTime === 'start'}
                  onPressDay={() => setPicking('start')}
                  onPressTime={() => setEditingTime(editingTime === 'start' ? null : 'start')}
                />
                {editingTime === 'start' && <TimeStepper value={startTime} onChange={changeStart} />}
                <View style={styles.row}>
                  <AppText variant="small" color="inkMuted" style={styles.rowLabel}>
                    Vége
                  </AppText>
                  <View style={styles.flex} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Vége: időpont"
                    accessibilityState={{ expanded: editingTime === 'end' }}
                    onPress={() => {
                      if (endsBeforeStart) setEndTime(addMinutes(startTime, 60));
                      setEditingTime(editingTime === 'end' ? null : 'end');
                    }}
                    style={[styles.timePill, editingTime === 'end' && styles.chipActive]}>
                    <AppText variant="bodyStrong" color={editingTime === 'end' ? 'onAccent' : 'ink'}>
                      {endsBeforeStart ? addMinutes(startTime, 60) : endTime}
                    </AppText>
                  </Pressable>
                </View>
                {editingTime === 'end' && <TimeStepper value={shownEnd} onChange={changeEnd} />}
                <DurationRow day={start} startTime={startTime} endTime={endsBeforeStart ? addMinutes(startTime, 60) : endTime} color={color} onChange={setEndTime} />
              </>
            ) : isTask ? (
              <DateRow label="Nap" day={start} onPressDay={() => setPicking('start')} />
            ) : (
              <>
                <Pressable accessibilityRole="switch" accessibilityState={{ checked: allDay }} onPress={() => setAllDay(!allDay)} style={styles.row}>
                  <AppText style={styles.flex}>Egész napos</AppText>
                  <View style={[styles.toggle, allDay && styles.toggleOn]}>
                    <View style={[styles.knob, allDay && styles.knobOn]} />
                  </View>
                </Pressable>
                <DateRow
                  label="Kezdés"
                  day={start}
                  time={allDay ? null : startTime}
                  timeOpen={editingTime === 'start'}
                  onPressDay={() => setPicking('start')}
                  onPressTime={() => setEditingTime(editingTime === 'start' ? null : 'start')}
                />
                {editingTime === 'start' && !allDay && <TimeStepper value={startTime} onChange={changeStart} />}
                <DateRow
                  label="Vége"
                  day={end}
                  time={allDay ? null : endsBeforeStart ? addMinutes(startTime, 60) : endTime}
                  timeOpen={editingTime === 'end'}
                  onPressDay={() => setPicking('end')}
                  onPressTime={() => {
                    if (endsBeforeStart) setEndTime(addMinutes(startTime, 60));
                    setEditingTime(editingTime === 'end' ? null : 'end');
                  }}
                />
                {editingTime === 'end' && !allDay && <TimeStepper value={shownEnd} onChange={changeEnd} />}
                {!allDay && start === end && (
                  <DurationRow
                    day={start}
                    startTime={startTime}
                    endTime={endsBeforeStart ? addMinutes(startTime, 60) : endTime}
                    color={color}
                    excludeId={existing?.id}
                    onChange={setEndTime}
                  />
                )}
              </>
            )}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
      <DayPickerSheet
        visible={picking !== null}
        title={picking === 'end' ? 'Vége' : isTask ? 'Nap' : 'Kezdés'}
        current={picking === 'end' ? end : start}
        onPick={pickDay}
        onClose={() => setPicking(null)}
      />
    </>
  );
}

function DateRow({
  label,
  day,
  time,
  timeOpen,
  onPressDay,
  onPressTime,
}: {
  label: string;
  day: string;
  time?: string | null;
  timeOpen?: boolean;
  onPressDay(): void;
  onPressTime?(): void;
}) {
  return (
    <View style={styles.row}>
      <AppText variant="small" color="inkMuted" style={styles.rowLabel}>
        {label}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: nap`} onPress={onPressDay} style={styles.flex}>
        <AppText>{capitalize(formatLongDay(parseDayKey(day)))}</AppText>
      </Pressable>
      {time ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: időpont`}
          accessibilityState={{ expanded: timeOpen }}
          onPress={onPressTime}
          style={[styles.timePill, timeOpen && styles.chipActive]}>
          <AppText variant="bodyStrong" color={timeOpen ? 'onAccent' : 'ink'}>
            {time}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Hour and minute, each with − and +; minutes move in fives. */
function TimeStepper({ value, onChange }: { value: string; onChange(time: string, direction: 1 | -1): void }) {
  const [h, m] = value.split(':').map(Number);
  const set = (hour: number, minute: number) =>
    onChange(`${pad((hour + 24) % 24)}:${pad((minute + 60) % 60)}`, hour * 60 + minute > h * 60 + m ? 1 : -1);
  return (
    <View style={styles.stepper}>
      <Step label="Óra" value={pad(h)} onMinus={() => set(h - 1, m)} onPlus={() => set(h + 1, m)} />
      <AppText variant="heading">:</AppText>
      <Step label="Perc" value={pad(m)} onMinus={() => set(h, m - (m % 5 || 5))} onPlus={() => set(h, m + 5 - (m % 5))} />
    </View>
  );
}

function Step({ label, value, onMinus, onPlus }: { label: string; value: string; onMinus(): void; onPlus(): void }) {
  return (
    <View style={styles.step}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} le`} onPress={onMinus} style={styles.stepButton}>
        <AppText variant="heading">−</AppText>
      </Pressable>
      <AppText variant="heading" style={styles.stepValue}>
        {value}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} fel`} onPress={onPlus} style={styles.stepButton}>
        <AppText variant="heading">+</AppText>
      </Pressable>
    </View>
  );
}

const SLIDER_MIN = 15;
const SLIDER_MAX = 180;

/**
 * How long it lasts, on a slider from 15 minutes to 3 hours (longer: set the end
 * time), beside a small dial of the day so a clash shows before saving.
 */
function DurationRow({
  day,
  startTime,
  endTime,
  color,
  excludeId,
  onChange,
}: {
  day: string;
  startTime: string;
  endTime: string;
  color: string;
  excludeId?: string;
  onChange(endTime: string): void;
}) {
  const notes = useNotes();
  const events = useEvents();
  const start = toMinutes(startTime);
  const end = Math.max(start + 1, toMinutes(endTime));
  const others = dayItems(notes, events, day).filter((i) => i.id !== excludeId);
  const clash = others.some((i) => i.start < end && start < i.end && !(i.kind === 'event' && i.event.muted));
  return (
    <View style={styles.durationRow}>
      <View style={styles.flex}>
        <AppText variant="small" color="inkMuted">
          Időtartam: <AppText variant="small">{formatSpan(end - start)}</AppText>
        </AppText>
        <DurationSlider value={end - start} onChange={(length) => onChange(addMinutes(startTime, length))} />
        <View style={styles.sliderEnds}>
          <AppText variant="small" color="inkMuted">
            15 p
          </AppText>
          <AppText variant="small" color="inkMuted">
            3 ó
          </AppText>
        </View>
        {clash && (
          <AppText variant="small" color="orange">
            Ütközik a nap egy másik dolgával.
          </AppText>
        )}
      </View>
      <MiniDial size={92} arcs={toArcs(others)} ghost={{ start, end, color: colorOf(color) ?? Colors.blue }} />
    </View>
  );
}

/** A plain slider in 15-minute steps, on React Native's own touch responder (no gesture handler inside the modal). */
function DurationSlider({ value, onChange }: { value: number; onChange(minutes: number): void }) {
  const track = useRef<ComponentRef<typeof View>>(null);
  const spot = useRef({ x: 0, width: 1 });
  const [width, setWidth] = useState(0);
  const last = useRef(value);
  const pick = (pageX: number) => {
    const t = Math.max(0, Math.min(1, (pageX - spot.current.x) / spot.current.width));
    const minutes = Math.round((SLIDER_MIN + t * (SLIDER_MAX - SLIDER_MIN)) / 15) * 15;
    if (minutes === last.current) return;
    last.current = minutes;
    onChange(minutes);
  };
  const shown = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, value));
  const left = ((shown - SLIDER_MIN) / (SLIDER_MAX - SLIDER_MIN)) * width;
  return (
    <View
      ref={track}
      accessibilityRole="adjustable"
      accessibilityLabel="Időtartam"
      accessibilityValue={{ text: formatSpan(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, value + (e.nativeEvent.actionName === 'increment' ? 15 : -15))))}
      onLayout={(e) => {
        setWidth(e.nativeEvent.layout.width);
        track.current?.measure((_x, _y, w, _h, pageX) => (spot.current = { x: pageX, width: Math.max(1, w) }));
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        last.current = value;
        const pageX = e.nativeEvent.pageX;
        track.current?.measure((_x, _y, w, _h, x) => {
          spot.current = { x, width: Math.max(1, w) };
          pick(pageX);
        });
        // Keeps the sheet's scroll view from taking the drag over.
        return true;
      }}
      onResponderMove={(e) => pick(e.nativeEvent.pageX)}
      style={styles.slider}>
      <View style={styles.sliderTrack} />
      <View style={[styles.sliderFill, { width: left }]} />
      <View style={[styles.sliderKnob, { left: left - 12 }]} />
    </View>
  );
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  avoider: { flex: 1, justifyContent: 'flex-end' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { gap: Spacing.md },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.card,
    borderTopRightRadius: Radius.card,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    flexShrink: 1,
  },
  inner: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.md, flexShrink: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  close: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: { height: 40, paddingHorizontal: 18, borderRadius: Radius.pill, justifyContent: 'center' },
  savePill: { backgroundColor: Colors.blue },
  deletePill: { backgroundColor: Colors.dangerSoft },
  title: { color: Colors.ink, paddingVertical: Spacing.xs },
  chips: { flexDirection: 'row', gap: Spacing.sm },
  chip: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.line,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  swatchRing: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: { width: 24, height: 24, borderRadius: 12 },
  divider: { height: 1, backgroundColor: Colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44 },
  rowLabel: { width: 56 },
  toggle: { width: 48, height: 28, borderRadius: 14, backgroundColor: Colors.surfaceHigh, padding: 3 },
  toggleOn: { backgroundColor: Colors.blue },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: Colors.inkMuted },
  knobOn: { backgroundColor: Colors.onAccent, transform: [{ translateX: 20 }] },
  timePill: { height: 36, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Colors.surfaceHigh, justifyContent: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 34, textAlign: 'center' },
  durationRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  slider: { height: 36, justifyContent: 'center', marginHorizontal: 12 },
  sliderTrack: { height: 4, borderRadius: 2, backgroundColor: Colors.surfaceHigh },
  sliderFill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: Colors.blue },
  sliderKnob: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: Colors.ink },
  sliderEnds: { flexDirection: 'row', justifyContent: 'space-between' },
});
