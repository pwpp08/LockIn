import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';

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

/**
 * Lays overlapping tasks side by side: each gets a lane, and every task in a
 * cluster of overlapping ones shares the cluster's lane count.
 */
function layout(tasks: Block[]): { block: Block; lane: number; lanes: number }[] {
  const sorted = [...tasks].sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || endOf(b) - endOf(a));
  const out: { block: Block; lane: number; lanes: number }[] = [];
  let cluster: { block: Block; lane: number; lanes: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    cluster.forEach((c) => (c.lanes = laneEnds.length));
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const block of sorted) {
    const start = block.start ?? 0;
    if (start >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = endOf(block);
    clusterEnd = Math.max(clusterEnd, endOf(block));
    cluster.push({ block, lane, lanes: 0 });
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
 * The day split into hours, below the day's list. Tap a task (or an empty hour)
 * to plan when it happens: from–to, or just roughly when. Planned tasks also put
 * the checklist above in their time order.
 */
export function DayTimeline({ notes, day, isToday }: { notes: Note[]; day: string; isToday: boolean }) {
  const blocks = dayPage(notes, day)?.blocks ?? [];
  const tasks = plannable(blocks);
  const timed = tasks.filter(isTimed);
  const unplanned = tasks.filter((b) => !isTimed(b));
  const [editing, setEditing] = useState<Editing | null>(null);
  const now = useNowMinutes(isToday);

  const earliest = Math.min(...timed.map((b) => b.start ?? 1440), isToday ? now : 1440);
  const latest = Math.max(...timed.map(endOf), isToday ? now : 0);
  const firstHour = Math.min(DEFAULT_FIRST_HOUR, Math.floor(earliest / 60));
  const lastHour = Math.min(24, Math.max(DEFAULT_LAST_HOUR, Math.ceil(latest / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const y = (minutes: number) => ((minutes - firstHour * 60) / 60) * HOUR;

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
          Írj fel feladatokat, aztán itt beoszthatod, mikor csinálod őket.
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
                onPress={() => setEditing({ blockId: b.id, start: defaultStart(timed, isToday ? now : null) })}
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

      <View style={[styles.grid, { height: hours.length * HOUR }]}>
        {hours.map((hour) => (
          <Pressable
            key={hour}
            accessibilityRole="button"
            accessibilityLabel={`${hour}:00 beosztása`}
            disabled={tasks.length === 0}
            onPress={(e) => {
              const offset = Math.floor((e.nativeEvent.locationY / HOUR) * 2) * 30;
              setEditing({ blockId: null, start: hour * 60 + Math.max(0, Math.min(30, offset)) });
            }}
            style={({ pressed }) => [styles.hourRow, { top: (hour - firstHour) * HOUR }, pressed && styles.hourPressed]}>
            <AppText variant="small" color="inkMuted" style={styles.hourLabel}>
              {`${hour}:00`}
            </AppText>
            <View style={styles.hourLine} />
          </Pressable>
        ))}

        <View pointerEvents="box-none" style={styles.lane}>
          {layout(timed).map(({ block, lane, lanes }) => {
            const start = block.start ?? 0;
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
                    left: `${(lane / lanes) * 100}%`,
                    width: `${100 / lanes}%`,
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
        </View>

        {isToday && now >= firstHour * 60 && now <= lastHour * 60 && (
          <View pointerEvents="none" style={[styles.now, { top: y(now) - 1 }]}>
            <View style={styles.nowDot} />
            <View style={styles.nowLine} />
          </View>
        )}
      </View>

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
          <PillButton
            label="Kivétel"
            kind="outline"
            style={styles.action}
            onPress={() => onSave(block.id, { start: null, end: null })}
          />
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
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.md, paddingLeft: Spacing.lg, gap: Spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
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
  hourRow: { position: 'absolute', left: 0, right: 0, height: HOUR, flexDirection: 'row', alignItems: 'flex-start' },
  hourPressed: { backgroundColor: Colors.blueMist },
  hourLabel: { width: LABEL_WIDTH, marginTop: -9 },
  hourLine: { flex: 1, height: 1, backgroundColor: Colors.line },
  lane: { position: 'absolute', top: 0, bottom: 0, left: LABEL_WIDTH, right: 0 },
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
  eventDone: { opacity: 0.5 },
  eventTitle: { fontWeight: '600' },
  eventTime: { opacity: 0.8 },
  now: { position: 'absolute', left: LABEL_WIDTH - 5, right: 0, flexDirection: 'row', alignItems: 'center' },
  nowDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.pink },
  nowLine: { flex: 1, height: 2, backgroundColor: Colors.pink },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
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
