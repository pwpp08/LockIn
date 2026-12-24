import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedRef, useAnimatedStyle, useSharedValue, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AppText } from '@/components/app-text';
import { Colors, Fonts, Radius, Spacing } from '@/constants/theme';
import { weekBars, type CalendarEvent, type WeekBar } from '@/features/calendar/events';
import { colorOf } from '@/features/notes/categories';
import { isTask, type Note } from '@/features/notes/model';
import { WEEKDAYS_SHORT, addDays, dayKey } from '@/lib/dates';

const MONTHS_LONG = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

export type DayMark = { colors: string[]; total: number; done: number };

/** "2026. december" */
export function formatMonth(month: Date): string {
  return `${month.getFullYear()}. ${MONTHS_LONG[month.getMonth()]}`;
}

/** The Monday-first weeks covering `month`, with the neighbouring months' days filling the edges. */
export function monthCells(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil(((first.getDay() + 6) % 7 + days) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Per day: its tasks' colours (uncoloured ones as muted gray) and done/total. */
export function dayMarks(notes: Note[]): Record<string, DayMark> {
  const out: Record<string, DayMark> = {};
  for (const note of notes) {
    if (note.day === null) continue;
    const tasks = note.blocks.filter((b) => isTask(b) && b.text.trim() !== '');
    if (tasks.length === 0) continue;
    out[note.day] = {
      colors: tasks.map((t) => colorOf(t.color) ?? Colors.inkMuted),
      total: tasks.length,
      done: tasks.filter((t) => t.done).length,
    };
  }
  return out;
}

/** A run of days chosen by holding a day and dragging (YYYY-MM-DD, `start` <= `end`). */
export type DayRange = { start: string; end: string };

type Props = {
  month: Date;
  onMonthChange(delta: number): void;
  selected: string | null;
  today: string;
  onPressDay(key: string): void;
  marks: Record<string, DayMark>;
  /** Big cells for the calendar screen, small ones for the day picker. */
  size?: 'big' | 'small';
  /** Lets rows of a list be dropped onto the days (see SortableList's dropZone). */
  gridRef?: AnimatedRef<View>;
  hovered?: SharedValue<number>;
  /** Drawn as coloured bars under the day numbers (big size only). */
  events?: CalendarEvent[];
  /** The days being chosen, outlined. */
  range?: DayRange | null;
  /** Holding a day and dragging chooses days; called on every change while dragging. */
  onRangeChange?(range: DayRange): void;
  /** The finger lifted after choosing days. */
  onRangeEnd?(range: DayRange): void;
};

const CELL_TOP = 52;
const BAR_HEIGHT = 16;
const BAR_STEP = BAR_HEIGHT + 3;
/** Lines of bars a week shows; more events on a day show as "+n". */
const MAX_LANES = 3;
const HOLD_MS = 300;

export function MonthGrid({
  month,
  onMonthChange,
  selected,
  today,
  onPressDay,
  marks,
  size = 'big',
  gridRef,
  hovered,
  events,
  range,
  onRangeChange,
  onRangeEnd,
}: Props) {
  const cells = monthCells(month);
  const big = size === 'big';
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const bars = big && events ? weeks.map((week) => weekBars(events, week[0])) : weeks.map(() => []);
  const lanes = Math.min(MAX_LANES, Math.max(0, ...bars.map((b) => Math.max(0, ...b.map((x) => x.lane + 1)))));
  const rowHeight = (big ? CELL_TOP : 44) + (lanes > 0 ? lanes * BAR_STEP + 4 : 0);

  const ownRef = useAnimatedRef<View>();
  const ref = gridRef ?? ownRef;
  const layout = useSharedValue({ width: 0, height: 0, rows: weeks.length });
  const anchor = useSharedValue(-1);
  const current = useSharedValue(-1);

  const rangeOf = (a: number, b: number): DayRange => {
    const [from, to] = a <= b ? [a, b] : [b, a];
    return { start: dayKey(cells[from]), end: dayKey(cells[to]) };
  };
  const report = (a: number, b: number) => onRangeChange?.(rangeOf(a, b));
  const finish = (a: number, b: number) => onRangeEnd?.(rangeOf(a, b));

  const select = usePanGesture({
    enabled: onRangeEnd !== undefined,
    activateAfterLongPress: HOLD_MS,
    onActivate: (e) => {
      'worklet';
      const cell = cellAt(e.x, e.y, layout.get());
      anchor.set(cell);
      current.set(cell);
      scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle.Medium);
      scheduleOnRN(report, cell, cell);
    },
    onUpdate: (e) => {
      'worklet';
      if (anchor.get() < 0) return;
      const cell = cellAt(e.x, e.y, layout.get());
      if (cell === current.get()) return;
      current.set(cell);
      scheduleOnRN(Haptics.selectionAsync);
      scheduleOnRN(report, anchor.get(), cell);
    },
    onDeactivate: () => {
      'worklet';
      if (anchor.get() < 0) return;
      scheduleOnRN(finish, anchor.get(), current.get());
      anchor.set(-1);
      current.set(-1);
    },
  });

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Arrow direction="back" onPress={() => onMonthChange(-1)} />
        <AppText variant={big ? 'heading' : 'bodyStrong'} style={styles.monthName}>
          {formatMonth(month)}
        </AppText>
        <Arrow direction="forward" onPress={() => onMonthChange(1)} />
      </View>
      <View style={styles.weekdays}>
        {WEEKDAYS_SHORT.map((d) => (
          <AppText key={d} variant="small" color="inkMuted" style={styles.weekday}>
            {d}
          </AppText>
        ))}
      </View>
      <GestureDetector gesture={select}>
        <Animated.View
          ref={ref}
          collapsable={false}
          onLayout={(e) => layout.set({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height, rows: weeks.length })}>
          {weeks.map((week, w) => (
            <View key={dayKey(week[0])} style={[styles.week, { height: rowHeight }]}>
              {week.map((date, d) => {
                const key = dayKey(date);
                return (
                  <DayCell
                    key={key}
                    index={w * 7 + d}
                    date={date}
                    inMonth={date.getMonth() === month.getMonth()}
                    isToday={key === today}
                    isSelected={key === selected}
                    mark={marks[key]}
                    big={big}
                    hovered={hovered}
                    holdable={onRangeEnd !== undefined}
                    onPress={() => onPressDay(key)}
                  />
                );
              })}
              {bars[w].map((bar) =>
                bar.lane < lanes ? (
                  <EventBar key={bar.event.id} bar={bar} top={CELL_TOP + bar.lane * BAR_STEP} />
                ) : null,
              )}
              {lanes === MAX_LANES && <Overflow bars={bars[w]} top={CELL_TOP + (MAX_LANES - 1) * BAR_STEP} />}
              {range && <RangeOutline week={week} range={range} />}
            </View>
          ))}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function cellAt(x: number, y: number, layout: { width: number; height: number; rows: number }): number {
  'worklet';
  const col = Math.max(0, Math.min(6, Math.floor((x / Math.max(1, layout.width)) * 7)));
  const row = Math.max(0, Math.min(layout.rows - 1, Math.floor((y / Math.max(1, layout.height)) * layout.rows)));
  return row * 7 + col;
}

/** An event's coloured bar across its days in one week; square ends where it carries on into the next week. */
function EventBar({ bar, top }: { bar: WeekBar; top: number }) {
  const color = colorOf(bar.event.color) ?? Colors.blue;
  const columns = bar.endCol - bar.startCol + 1;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.bar,
        {
          top,
          left: `${(bar.startCol / 7) * 100}%`,
          width: `${(columns / 7) * 100}%`,
          paddingLeft: bar.continuesLeft ? 0 : 1,
          paddingRight: bar.continuesRight ? 0 : 1,
        },
      ]}>
      <View
        style={[
          styles.barFill,
          { backgroundColor: color },
          bar.continuesLeft && styles.flatLeft,
          bar.continuesRight && styles.flatRight,
        ]}>
        {/* Cut off, not "…": on a one-day bar the dots take the room of two letters. */}
        <AppText numberOfLines={1} ellipsizeMode="clip" style={styles.barText}>
          {bar.event.title.trim() || 'Névtelen'}
        </AppText>
      </View>
    </View>
  );
}

/** On days with more events than fit, the last line says how many are hidden. */
function Overflow({ bars, top }: { bars: WeekBar[]; top: number }) {
  const hidden = Array(7).fill(0) as number[];
  /** Days with a bar below the last line, which is never drawn. */
  const deep = Array(7).fill(false) as boolean[];
  for (const bar of bars) {
    if (bar.lane < MAX_LANES - 1) continue;
    for (let c = bar.startCol; c <= bar.endCol; c++) {
      hidden[c]++;
      if (bar.lane >= MAX_LANES) deep[c] = true;
    }
  }
  // A day whose last line holds a single event keeps the bar; only more than one becomes "+n".
  return (
    <>
      {hidden.map((n, c) =>
        n > 1 || deep[c] ? (
          <View key={c} pointerEvents="none" style={[styles.bar, styles.more, { top, left: `${(c / 7) * 100}%`, width: `${100 / 7}%` }]}>
            <AppText style={styles.moreText}>+{n}</AppText>
          </View>
        ) : null,
      )}
    </>
  );
}

/** The outline around the chosen days, one box per week they touch. */
function RangeOutline({ week, range }: { week: Date[]; range: DayRange }) {
  const keys = week.map(dayKey);
  const first = keys.findIndex((k) => k >= range.start && k <= range.end);
  if (first < 0) return null;
  let last = first;
  while (last < 6 && keys[last + 1] <= range.end) last++;
  return (
    <View
      pointerEvents="none"
      style={[styles.outline, { left: `${(first / 7) * 100}%`, width: `${((last - first + 1) / 7) * 100}%` }]}
    />
  );
}

function DayCell({
  index,
  date,
  inMonth,
  isToday,
  isSelected,
  mark,
  big,
  hovered,
  holdable,
  onPress,
}: {
  index: number;
  date: Date;
  inMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  mark: DayMark | undefined;
  big: boolean;
  hovered?: SharedValue<number>;
  holdable: boolean;
  onPress(): void;
}) {
  const complete = mark !== undefined && mark.done === mark.total;
  const hoverStyle = useAnimatedStyle(() => ({ opacity: hovered && hovered.get() === index ? 1 : 0 }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${date.getMonth() + 1}. hó ${date.getDate()}.${mark ? `, ${mark.done} / ${mark.total} kész` : ''}`}
      accessibilityHint={holdable ? 'Tartsd nyomva és húzd a napok kijelöléséhez' : undefined}
      onPress={onPress}
      // Holding a day chooses days instead (the grid's gesture), so a hold never also opens it.
      onLongPress={holdable ? () => {} : undefined}
      delayLongPress={HOLD_MS}
      style={styles.cell}>
      <View style={[styles.cellInner, { height: (big ? CELL_TOP : 44) - 4 }, isSelected && styles.cellSelected, !isSelected && isToday && styles.cellToday]}>
        <AppText
          variant={big ? 'bodyStrong' : 'small'}
          color={isSelected ? 'onAccent' : inMonth ? 'ink' : 'inkMuted'}
          style={!inMonth && styles.otherMonth}>
          {date.getDate()}
        </AppText>
        {mark && (
          <View style={styles.marks}>
            {complete ? (
              <Svg width={12} height={10} viewBox="0 0 16 13">
                <Path d="M2 7 L6 11 L14 2" stroke={isSelected ? Colors.onAccent : Colors.olive} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            ) : (
              mark.colors.slice(0, big ? 4 : 3).map((c, i) => (
                <View key={i} style={[styles.dot, { backgroundColor: isSelected ? Colors.onAccent : c }]} />
              ))
            )}
          </View>
        )}
      </View>
      {hovered && <Animated.View pointerEvents="none" style={[styles.hover, hoverStyle]} />}
    </Pressable>
  );
}

function Arrow({ direction, onPress }: { direction: 'back' | 'forward'; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction === 'back' ? 'Előző hónap' : 'Következő hónap'}
      onPress={onPress}
      hitSlop={8}
      style={styles.arrow}>
      <Svg width={14} height={14} viewBox="0 0 14 14">
        <Path
          d={direction === 'back' ? 'M9 2 L4 7 L9 12' : 'M5 2 L10 7 L5 12'}
          stroke={Colors.ink}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.xs },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingBottom: Spacing.xs },
  monthName: { flex: 1, textAlign: 'center' },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdays: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center' },
  week: { flexDirection: 'row' },
  cell: { width: `${100 / 7}%`, height: '100%', padding: 2 },
  cellInner: { borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 3 },
  bar: { position: 'absolute', height: BAR_HEIGHT },
  barFill: { flex: 1, borderRadius: 5, justifyContent: 'center', paddingHorizontal: 4 },
  flatLeft: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  flatRight: { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  barText: { fontFamily: Fonts.bodySemiBold, fontSize: 11, lineHeight: 14, color: Colors.onAccent },
  more: { paddingHorizontal: 2 },
  moreText: {
    flex: 1,
    borderRadius: 5,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceHigh,
    textAlign: 'center',
    fontFamily: Fonts.bodySemiBold,
    fontSize: 11,
    lineHeight: BAR_HEIGHT,
    color: Colors.ink,
  },
  outline: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: Colors.ink,
  },
  cellSelected: { backgroundColor: Colors.blue },
  cellToday: { borderWidth: 1.5, borderColor: Colors.blue },
  otherMonth: { opacity: 0.5 },
  marks: { flexDirection: 'row', gap: 3, height: 10, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  hover: {
    position: 'absolute',
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.ink,
    backgroundColor: 'rgba(242, 239, 233, 0.12)',
  },
});
