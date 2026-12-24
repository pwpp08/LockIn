import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useNotes } from '@/features/notes/store';
import { addDays, dayKey, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

import { MonthGrid, dayMarks } from './month-grid';

/** A bottom sheet to choose a day: quick picks and the month grid. */
export function DayPickerSheet({
  visible,
  title,
  current,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  /** The day the thing is on now (highlighted), if any. */
  current: string | null;
  onPick(day: string): void;
  onClose(): void;
}) {
  const insets = useSafeAreaInsets();
  const today = useToday();
  const notes = useNotes();
  const [month, setMonth] = useState(() => (current ? parseDayKey(current) : today));
  // Each opening starts on the month of the current day, not the one last browsed.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setMonth(current ? parseDayKey(current) : today);
  }

  const nextMonday = addDays(today, 7 - ((today.getDay() + 6) % 7));
  const quick = [
    { label: 'Ma', day: dayKey(today) },
    { label: 'Holnap', day: dayKey(addDays(today, 1)) },
    { label: 'Jövő hét', day: dayKey(nextMonday) },
  ].filter((q) => q.day !== current);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable accessibilityLabel="Bezárás" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
        <View style={styles.inner}>
          <AppText variant="heading">{title}</AppText>
          <View style={styles.quickRow}>
            {quick.map((q) => (
              <Pressable key={q.label} accessibilityRole="button" onPress={() => onPick(q.day)} style={styles.quick}>
                <AppText variant="small">{q.label}</AppText>
              </Pressable>
            ))}
          </View>
          <MonthGrid
            month={month}
            onMonthChange={(d) => setMonth(new Date(month.getFullYear(), month.getMonth() + d, 1))}
            selected={current}
            today={dayKey(today)}
            onPressDay={(day) => day !== current && onPick(day)}
            marks={dayMarks(notes)}
            size="small"
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  inner: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.md },
  quickRow: { flexDirection: 'row', gap: Spacing.sm },
  quick: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
});
