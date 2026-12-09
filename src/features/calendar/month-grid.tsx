import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';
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
};

export function MonthGrid({ month, onMonthChange, selected, today, onPressDay, marks, size = 'big', gridRef, hovered }: Props) {
  const cells = monthCells(month);
  const big = size === 'big';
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
      <Animated.View ref={gridRef} style={styles.grid} collapsable={false}>
        {cells.map((date, i) => {
          const key = dayKey(date);
          return (
            <DayCell
              key={key}
              index={i}
              date={date}
              inMonth={date.getMonth() === month.getMonth()}
              isToday={key === today}
              isSelected={key === selected}
              mark={marks[key]}
              big={big}
              hovered={hovered}
              onPress={() => onPressDay(key)}
            />
          );
        })}
      </Animated.View>
    </View>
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
  onPress(): void;
}) {
  const complete = mark !== undefined && mark.done === mark.total;
  const hoverStyle = useAnimatedStyle(() => ({ opacity: hovered && hovered.get() === index ? 1 : 0 }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${date.getMonth() + 1}. hó ${date.getDate()}.${mark ? `, ${mark.done} / ${mark.total} kész` : ''}`}
      onPress={onPress}
      style={[styles.cell, { height: big ? 58 : 44 }]}>
      <View style={[styles.cellInner, isSelected && styles.cellSelected, !isSelected && isToday && styles.cellToday]}>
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
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, padding: 2 },
  cellInner: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 3 },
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
