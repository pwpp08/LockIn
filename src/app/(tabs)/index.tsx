import { Link } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { NextEvent, QuickStart } from '@/features/calendar/next-up';
import { DayLines, DayStatus, TOOLBAR_SPACE, useDayEditor } from '@/features/notes/day-page';
import { DayTimeline } from '@/features/notes/day-timeline';
import { dayPage, dayStatuses, overdueTasks } from '@/features/notes/model';
import { NotesStore, useNotes } from '@/features/notes/store';
import { WEEKDAYS_SHORT, addDays, dayKey, formatLongDay, formatRelativeDay, isSameDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

/** Days shown at once in the strip: few enough to be big and easy to hit. */
const STRIP_DAYS = 5;

/**
 * Each day has one page: tasks to tick (these keep the apps locked) mixed with any
 * notes for the day. Free-standing notes live on the Jegyzetek tab; the month view
 * is behind the calendar button.
 */
export default function TodayScreen() {
  const today = useToday();
  const notes = useNotes();
  const [selected, setSelected] = useState<string | null>(null);
  const [stripShift, setStripShift] = useState(0);

  const todayKey = dayKey(today);
  const selectedKey = selected ?? todayKey;
  const isToday = selectedKey === todayKey;
  const stripStart = addDays(today, -1 + stripShift * STRIP_DAYS);
  const stripDays = Array.from({ length: STRIP_DAYS }, (_, i) => addDays(stripStart, i));
  const statuses = dayStatuses(notes, stripStart, STRIP_DAYS);
  const overdue = isToday ? overdueTasks(notes, todayKey) : [];
  const hasLines = (dayPage(notes, selectedKey)?.blocks.length ?? 0) > 0;
  const editor = useDayEditor(notes, selectedKey);

  const goToday = () => {
    setSelected(null);
    setStripShift(0);
  };

  return (
    <Screen overlay={editor.overlay} keyboardOffset={TOOLBAR_SPACE}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <AppText variant="small" color="inkMuted">
            {formatLongDay(parseDayKey(selectedKey))}
          </AppText>
          <AppText variant="display">{isToday ? 'Ma' : capitalize(formatRelativeDay(selectedKey, today))}</AppText>
        </View>
        {!isToday && (
          <Pressable accessibilityRole="button" onPress={goToday} style={styles.todayPill}>
            <AppText variant="small" color="onAccent">
              Vissza mára
            </AppText>
          </Pressable>
        )}
        <Link href="/naptar" asChild>
          <RoundButton label="Naptár">
            <Path
              d="M4 6 H18 V18 H4 Z M4 9.5 H18 M8 3.5 V7 M14 3.5 V7"
              stroke={Colors.ink}
              strokeWidth={1.9}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </RoundButton>
        </Link>
        <Link href="/beallitasok" asChild>
          <RoundButton label="Beállítások">
            <Path d="M3 6 H19 M3 16 H19" stroke={Colors.ink} strokeWidth={2} strokeLinecap="round" />
            <Circle cx={8} cy={6} r={2.6} fill={Colors.surface} stroke={Colors.ink} strokeWidth={2} />
            <Circle cx={14} cy={16} r={2.6} fill={Colors.surface} stroke={Colors.ink} strokeWidth={2} />
          </RoundButton>
        </Link>
      </View>

      <View style={styles.stripRow}>
        <StripArrow direction="back" onPress={() => setStripShift(stripShift - 1)} />
        {stripDays.map((day) => {
          const key = dayKey(day);
          const active = key === selectedKey;
          const status = statuses[key];
          const complete = status.total > 0 && status.done === status.total;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={formatLongDay(day)}
              onPress={() => setSelected(key === todayKey ? null : key)}
              style={[styles.day, active && styles.dayActive, !active && isSameDay(day, today) && styles.dayToday]}>
              <AppText variant="small" color={active ? 'onAccent' : 'inkMuted'}>
                {isSameDay(day, today) ? 'Ma' : WEEKDAYS_SHORT[(day.getDay() + 6) % 7]}
              </AppText>
              <AppText variant="heading" color={active ? 'onAccent' : 'ink'}>
                {day.getDate()}
              </AppText>
              <View
                style={[
                  styles.dayDot,
                  status.total > 0 && {
                    backgroundColor: complete ? Colors.olive : active ? Colors.onAccent : Colors.inkMuted,
                  },
                ]}
              />
            </Pressable>
          );
        })}
        <StripArrow direction="forward" onPress={() => setStripShift(stripShift + 1)} />
      </View>

      {!editor.editing && <DayStatus notes={notes} day={selectedKey} isToday={isToday} />}
      {!editor.editing && isToday && <NextEvent today={today} />}

      <DayLines editor={editor} hasLines={hasLines} />
      {!editor.editing && isToday && <QuickStart />}

      {overdue.length > 0 && (
        <View style={styles.card}>
          <AppText variant="bodyStrong">Elmaradt ({overdue.length})</AppText>
          {overdue.slice(0, 5).map((ref) => (
            <View key={ref.block.id} style={styles.overdueRow}>
              <AppText numberOfLines={1} style={styles.flex}>
                {ref.block.text}
              </AppText>
              <AppText variant="small" color="inkMuted">
                {formatRelativeDay(ref.note.day ?? todayKey, today)}
              </AppText>
            </View>
          ))}
          {overdue.length > 5 && (
            <AppText variant="small" color="inkMuted">
              és még {overdue.length - 5}
            </AppText>
          )}
          <PillButton
            label="Áthozás mára"
            kind="outline"
            style={styles.overdueButton}
            onPress={() =>
              NotesStore.moveTasksToDay(
                overdue.map((r) => ({ noteId: r.note.id, blockId: r.block.id })),
                todayKey,
              )
            }
          />
        </View>
      )}

      <DayTimeline notes={notes} day={selectedKey} isToday={isToday} />
    </Screen>
  );
}

function RoundButton({ label, children, ...rest }: { label: string; children: ReactNode; onPress?(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} {...rest} style={styles.round}>
      <Svg width={22} height={22} viewBox="0 0 22 22">
        {children}
      </Svg>
    </Pressable>
  );
}

function StripArrow({ direction, onPress }: { direction: 'back' | 'forward'; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction === 'back' ? 'Korábbi napok' : 'Későbbi napok'}
      onPress={onPress}
      hitSlop={8}
      style={styles.arrow}>
      <Svg width={14} height={14} viewBox="0 0 14 14">
        <Path
          d={direction === 'back' ? 'M9 2 L4 7 L9 12' : 'M5 2 L10 7 L5 12'}
          stroke={Colors.inkMuted}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  headerText: { gap: 2, flex: 1 },
  round: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayPill: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Colors.blue,
    justifyContent: 'center',
    marginTop: 4,
  },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: -Spacing.sm, marginTop: -Spacing.sm },
  arrow: { width: 22, height: 48, alignItems: 'center', justifyContent: 'center' },
  day: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.sm,
    borderRadius: 18,
    backgroundColor: Colors.surface,
  },
  dayActive: { backgroundColor: Colors.blue },
  dayToday: { borderWidth: 1.5, borderColor: Colors.blue },
  dayDot: { width: 6, height: 6, borderRadius: 3, marginTop: 2 },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.sm },
  overdueButton: { minHeight: 44, marginTop: Spacing.xs },
  flex: { flex: 1 },
  overdueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
