import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { DayPickerSheet } from '@/features/calendar/day-picker';
import { MAX_DAY_MS, addStudyOnDay, othersOnDay, setStudyOnDay, useStudyLog } from '@/features/stats/study-log';
import { formatMinutes } from '@/features/timer/model';
import { addDays, dayKey, formatLongDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

type Mode = 'add' | 'set';

const QUICK = [15, 30, 45, 60, 90, 120];
const MAX_DAY_MIN = MAX_DAY_MS / 60_000;

/**
 * Study done without the timer, typed in by hand. "Hozzáadás" adds to the day;
 * "Javítás" sets the day's total, to fix a wrong number (0 clears the day).
 */
export function ManualEntrySheet({ day, onClose }: { day: string | null; onClose(): void }) {
  return (
    <Modal visible={day !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {day !== null && <SheetBody initialDay={day} onClose={onClose} />}
    </Modal>
  );
}

function SheetBody({ initialDay, onClose }: { initialDay: string; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const today = useToday();
  const log = useStudyLog();
  const [day, setDay] = useState(initialDay);
  const [mode, setMode] = useState<Mode>('add');
  const [minutes, setMinutes] = useState(30);
  const [picking, setPicking] = useState(false);

  const todayKey = dayKey(today);
  const yesterdayKey = dayKey(addDays(today, -1));
  const isFuture = day > todayKey;
  const beforeMin = Math.round((log[day] ?? 0) / 60_000);
  const maxMinutes = mode === 'add' ? MAX_DAY_MIN - beforeMin : MAX_DAY_MIN;
  /** In "Javítás", the other devices' time on the day stays: the total can't go below it. */
  const minMinutes = mode === 'set' ? Math.ceil(othersOnDay(day) / 60_000) : 0;
  const afterMin = mode === 'add' ? Math.min(MAX_DAY_MIN, beforeMin + minutes) : Math.max(minMinutes, minutes);
  const unchanged = afterMin === beforeMin;

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    // "Javítás" starts from what the day has now, so a small fix is a tap or two.
    setMinutes(next === 'set' ? beforeMin : 30);
  };
  const pickDay = (next: string) => {
    setDay(next);
    // "Javítás" shows the chosen day's own total.
    if (mode === 'set') setMinutes(Math.round((log[next] ?? 0) / 60_000));
  };
  const clamp = (value: number) => Math.max(minMinutes, Math.min(maxMinutes, value));

  const save = () => {
    if (isFuture || unchanged) return;
    if (mode === 'add') addStudyOnDay(day, minutes * 60_000);
    else setStudyOnDay(day, afterMin * 60_000);
    onClose();
  };

  const dayLabel = day === todayKey ? 'Ma' : day === yesterdayKey ? 'Tegnap' : capitalize(formatLongDay(parseDayKey(day)));

  return (
    <>
      <Pressable accessibilityLabel="Bezárás" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
        <View style={styles.inner}>
          <View style={styles.topRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Bezárás" onPress={onClose} hitSlop={8} style={styles.close}>
              <Svg width={20} height={20} viewBox="0 0 20 20">
                <Path d="M4 4 L16 16 M16 4 L4 16" stroke={Colors.ink} strokeWidth={2.2} strokeLinecap="round" />
              </Svg>
            </Pressable>
            <AppText variant="heading" style={styles.flex}>
              Tanulás beírása
            </AppText>
          </View>

          <View style={styles.segment}>
            {(
              [
                ['add', 'Hozzáadás'],
                ['set', 'Napi összeg javítása'],
              ] as const
            ).map(([value, label]) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === value }}
                onPress={() => switchMode(value)}
                style={[styles.segmentItem, mode === value && styles.segmentActive]}>
                <AppText variant="small" color={mode === value ? 'onAccent' : 'ink'} numberOfLines={1}>
                  {label}
                </AppText>
              </Pressable>
            ))}
          </View>

          <View style={styles.row}>
            <AppText variant="small" color="inkMuted" style={styles.rowLabel}>
              Nap
            </AppText>
            <View style={styles.chips}>
              {[
                ['Ma', todayKey],
                ['Tegnap', yesterdayKey],
              ].map(([label, key]) => (
                <Chip key={key} label={label} active={day === key} onPress={() => pickDay(key)} />
              ))}
              <Chip
                label={day !== todayKey && day !== yesterdayKey ? dayLabel : 'Más nap…'}
                active={day !== todayKey && day !== yesterdayKey}
                onPress={() => setPicking(true)}
              />
            </View>
          </View>

          <AppText variant="display" style={styles.amountValue} accessibilityLiveRegion="polite">
            {formatMinutes(minutes)}
          </AppText>
          <View style={styles.amount}>
            <Step label="Óra" onMinus={() => setMinutes(clamp(minutes - 60))} onPlus={() => setMinutes(clamp(minutes + 60))} />
            <Step label="Perc" small onMinus={() => setMinutes(clamp(minutes - 5))} onPlus={() => setMinutes(clamp(minutes + 5))} />
          </View>

          {mode === 'add' && (
            <View style={[styles.chips, styles.quick]}>
              {QUICK.map((q) => (
                <Chip key={q} label={formatMinutes(q)} active={minutes === q} onPress={() => setMinutes(clamp(q))} />
              ))}
            </View>
          )}

          <AppText variant="small" color={isFuture ? 'danger' : 'inkMuted'} style={styles.summary}>
            {isFuture
              ? 'Jövőbeli napra még nem írhatsz tanulást.'
              : `${dayLabel}: ${formatMinutes(beforeMin)} → ${formatMinutes(afterMin)}`}
          </AppText>

          <PillButton
            label={mode === 'set' && afterMin === 0 && beforeMin > 0 ? 'Nap törlése' : 'Mentés'}
            onPress={save}
            disabled={isFuture || unchanged}
          />
        </View>
      </View>
      <DayPickerSheet
        visible={picking}
        title="Melyik napon tanultál?"
        current={day}
        onPick={(picked) => {
          pickDay(picked);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}>
      <AppText variant="small" color={active ? 'onAccent' : 'ink'} numberOfLines={1}>
        {label}
      </AppText>
    </Pressable>
  );
}

function Step({ label, small, onMinus, onPlus }: { label: string; small?: boolean; onMinus(): void; onPlus(): void }) {
  return (
    <View style={styles.step}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${small ? 5 : 1} ${label.toLowerCase()} kevesebb`}
        onPress={onMinus}
        style={styles.stepButton}>
        <AppText variant="heading">−</AppText>
      </Pressable>
      <AppText variant="small" color="inkMuted" style={styles.stepLabel}>
        {small ? '5 perc' : '1 óra'}
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${small ? 5 : 1} ${label.toLowerCase()} több`}
        onPress={onPlus}
        style={styles.stepButton}>
        <AppText variant="heading">+</AppText>
      </Pressable>
    </View>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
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
  segment: { flexDirection: 'row', backgroundColor: Colors.surfaceHigh, borderRadius: Radius.pill, padding: 3 },
  segmentItem: {
    flex: 1,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  segmentActive: { backgroundColor: Colors.blue },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44 },
  rowLabel: { width: 36 },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  quick: { flex: 0, justifyContent: 'center' },
  chip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.line,
    justifyContent: 'center',
    maxWidth: '100%',
  },
  chipActive: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  amount: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.lg },
  amountValue: { textAlign: 'center' },
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  stepButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: { minWidth: 40, textAlign: 'center' },
  summary: { textAlign: 'center' },
});
