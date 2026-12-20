import { useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors, MaxContentWidth, Radius, Spacing, Type } from '@/constants/theme';
import { PALETTE, colorKey, colorOf, useCategoryNames } from '@/features/notes/categories';
import { newBlock } from '@/features/notes/model';
import { NotesStore, getDayPage } from '@/features/notes/store';
import { backIsDoneThen } from '@/lib/back-is-done';
import { formatLongDay, parseDayKey } from '@/lib/dates';

import { DayPickerSheet } from './day-picker';
import { EventsStore, nextEventColor, type CalendarEvent } from './events';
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
      const blocks = getDayPage(start)?.blocks.filter((b) => b.text.trim() !== '') ?? [];
      // Made on the timeline: the task is planned into the times chosen there.
      const planned = draft.times ? { start: toMinutes(startTime), end: toMinutes(endsBeforeStart ? addMinutes(startTime, 60) : endTime) } : {};
      NotesStore.setDayBlocks(start, [...blocks, newBlock('task', { text: title.trim() || 'Új feladat', color, ...planned })]);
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

  const categoryName = names[color]?.trim();

  return (
    <>
      <Pressable accessibilityLabel="Bezárás" style={styles.backdrop} onPress={onClose} />
      <KeyboardAvoidingView behavior="padding" style={styles.avoider} pointerEvents="box-none">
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
                {editingTime === 'start' && <TimeStepper value={startTime} onChange={setStartTime} />}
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
                {editingTime === 'end' && <TimeStepper value={endsBeforeStart ? addMinutes(startTime, 60) : endTime} onChange={setEndTime} />}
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
                {editingTime === 'start' && !allDay && <TimeStepper value={startTime} onChange={setStartTime} />}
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
                {editingTime === 'end' && !allDay && <TimeStepper value={endsBeforeStart ? addMinutes(startTime, 60) : endTime} onChange={setEndTime} />}
              </>
            )}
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
function TimeStepper({ value, onChange }: { value: string; onChange(time: string): void }) {
  const [h, m] = value.split(':').map(Number);
  const set = (hour: number, minute: number) => onChange(`${pad((hour + 24) % 24)}:${pad((minute + 60) % 60)}`);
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
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.card,
    borderTopRightRadius: Radius.card,
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
  },
  inner: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.md },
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
});
