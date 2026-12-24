import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { dayDiff, useEvents } from '@/features/calendar/events';
import { colorOf } from '@/features/notes/categories';
import { formatMinutes, totalMinutes } from '@/features/timer/model';
import { useTimer } from '@/features/timer/timer-store';
import { addDays, dayKey } from '@/lib/dates';

/** How far ahead an event is announced on Ma. */
const AHEAD_DAYS = 30;

/** The next event after today ("Biokémia vizsga · 19 nap múlva"), so an exam doesn't arrive unannounced. */
export function NextEvent({ today }: { today: Date }) {
  const events = useEvents();
  const todayKey = dayKey(today);
  const last = dayKey(addDays(today, AHEAD_DAYS));
  const next = events
    .filter((e) => !e.muted && e.start > todayKey && e.start <= last)
    .sort((a, b) => a.start.localeCompare(b.start) || (a.startTime ?? '').localeCompare(b.startTime ?? ''))[0];
  if (!next) return null;
  const days = dayDiff(todayKey, next.start);
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/naptar')} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={[styles.bar, { backgroundColor: colorOf(next.color) ?? Colors.blue }]} />
      <AppText numberOfLines={1} style={styles.flex}>
        {next.title.trim() || 'Esemény'}
      </AppText>
      <AppText variant="small" color="inkMuted">
        {days === 1 ? 'holnap' : `${days} nap múlva`}
      </AppText>
    </Pressable>
  );
}

/** Starts the last chain straight from Ma; the dock takes over once it runs. */
export function QuickStart() {
  const timer = useTimer();
  if (timer.run || timer.finished || timer.draft.length === 0) return null;
  const name = timer.activeTemplate?.name.trim();
  return (
    <PillButton
      label={`Tanulás indítása · ${name ? `${name}, ` : ''}${formatMinutes(totalMinutes(timer.draft))}`}
      kind="outline"
      onPress={() => {
        timer.start();
        router.push('/fokusz');
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.card,
    backgroundColor: Colors.surface,
  },
  bar: { width: 6, height: 24, borderRadius: 3 },
  pressed: { opacity: 0.8 },
});
