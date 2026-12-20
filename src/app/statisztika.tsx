import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { Chip } from '@/features/notes/block-editor';
import { ManualEntrySheet } from '@/features/stats/manual-entry-sheet';
import { StudyChart } from '@/features/stats/study-chart';
import { statsFor, streak, studyHistory, useStudyLog } from '@/features/stats/study-log';
import { formatMinutes } from '@/features/timer/model';
import { dayKey, formatRelativeDay, formatLongDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

const RANGES = [7, 30] as const;
const HISTORY_PAGE = 14;

const fmt = (ms: number) => formatMinutes(ms / 60_000);

/** How much she studied each day: every timer run adds its study time to its day, and she can type in study done without it. */
export default function StatsScreen() {
  const log = useStudyLog();
  const today = useToday();
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  const [historyShown, setHistoryShown] = useState(HISTORY_PAGE);
  /** The day the manual entry sheet is open on, if it is. */
  const [entryDay, setEntryDay] = useState<string | null>(null);

  const stats = statsFor(log, today, range);
  const todayMs = log[dayKey(today)] ?? 0;
  const inARow = streak(log, today);
  const history = studyHistory(log);
  const allTimeMs = history.reduce((sum, d) => sum + d.ms, 0);
  const maxDay = Math.max(1, ...history.map((d) => d.ms));

  return (
    <Screen withTabBar={false}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Vissza"
          onPress={() => router.back()}
          hitSlop={6}
          style={styles.iconButton}>
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path d="M14 5 L7 12 L14 19" stroke={Colors.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Pressable>
        <AppText variant="title" style={styles.flex}>
          Statisztika
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tanulás beírása kézzel"
          onPress={() => setEntryDay(dayKey(today))}
          hitSlop={6}
          style={styles.addButton}>
          <Svg width={16} height={16} viewBox="0 0 16 16">
            <Path d="M8 2 V14 M2 8 H14" stroke={Colors.onAccent} strokeWidth={2.4} strokeLinecap="round" />
          </Svg>
          <AppText variant="bodyStrong" color="onAccent">
            Beírás
          </AppText>
        </Pressable>
      </View>

      <View style={styles.hero}>
        <AppText variant="small" color="onAccent">
          Ma tanultál
        </AppText>
        <AppText variant="display" color="onAccent">
          {fmt(todayMs)}
        </AppText>
        <AppText variant="small" color="onAccent">
          {inARow > 1
            ? `${inARow} napja tanulsz egymás után`
            : inARow === 1
              ? 'Holnap folytasd, és sorozat lesz belőle'
              : 'Indíts egy kört az Időzítőben, vagy írd be kézzel'}
        </AppText>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHead}>
          <AppText variant="heading" style={styles.flex}>
            Naponta
          </AppText>
          <View style={styles.chips}>
            {RANGES.map((r) => (
              <Chip key={r} label={`${r} nap`} active={range === r} onPress={() => setRange(r)} />
            ))}
          </View>
        </View>
        <StudyChart stats={stats} />
      </View>

      <View style={styles.tiles}>
        <Tile label={`Összesen (${range} nap)`} value={fmt(stats.totalMs)} />
        <Tile label="Napi átlag" value={fmt(stats.averageMs)} hint={`${range} nap alatt`} />
        <Tile label="Átlag tanulós napokon" value={fmt(stats.averageStudyDayMs)} hint={`${stats.studyDays} napon tanultál`} />
        <Tile
          label="Legjobb nap"
          value={stats.best ? fmt(stats.best.ms) : '–'}
          hint={stats.best ? formatRelativeDay(stats.best.key, today) : undefined}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.cardHead}>
          <AppText variant="heading" style={styles.flex}>
            Napok
          </AppText>
          {allTimeMs > 0 && (
            <AppText variant="small" color="inkMuted">
              Eddig összesen {fmt(allTimeMs)}
            </AppText>
          )}
        </View>
        {history.length === 0 ? (
          <AppText color="inkMuted">
            Még nincs mentett tanulás. Az időzítő minden körét ide írja, napokra bontva. Ha időzítő nélkül tanultál, a Beírás gombbal add
            hozzá.
          </AppText>
        ) : (
          history.slice(0, historyShown).map((d) => (
            <Pressable
              key={d.key}
              accessibilityRole="button"
              accessibilityHint="Idő hozzáadása vagy javítása ezen a napon"
              onPress={() => setEntryDay(d.key)}
              style={({ pressed }) => [styles.dayRow, pressed && styles.pressed]}>
              <View style={styles.dayText}>
                <AppText variant="body" style={styles.flex} numberOfLines={1}>
                  {capitalize(formatLongDay(parseDayKey(d.key)))}
                </AppText>
                <AppText variant="bodyStrong">{fmt(d.ms)}</AppText>
              </View>
              <View style={styles.dayTrack}>
                <View style={[styles.dayFill, { width: `${(d.ms / maxDay) * 100}%` }]} />
              </View>
            </Pressable>
          ))
        )}
        {history.length > historyShown && (
          <AppText variant="small" color="blue" onPress={() => setHistoryShown(historyShown + HISTORY_PAGE)} style={styles.more}>
            Továbbiak
          </AppText>
        )}
      </View>

      <ManualEntrySheet day={entryDay} onClose={() => setEntryDay(null)} />
    </Screen>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.tile}>
      <AppText variant="small" color="inkMuted">
        {label}
      </AppText>
      <AppText variant="heading">{value}</AppText>
      {hint && (
        <AppText variant="small" color="inkMuted">
          {hint}
        </AppText>
      )}
    </View>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButton: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: Radius.pill,
    backgroundColor: Colors.blue,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pressed: { opacity: 0.6 },
  hero: { backgroundColor: Colors.blue, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.xs },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.md, gap: Spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  chips: { flexDirection: 'row', gap: Spacing.xs },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    padding: Spacing.md,
    gap: 2,
  },
  dayRow: { gap: 6, paddingVertical: 6 },
  dayText: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
  dayTrack: { height: 6, borderRadius: Radius.pill, backgroundColor: Colors.surfaceHigh, overflow: 'hidden' },
  dayFill: { height: '100%', borderRadius: Radius.pill, backgroundColor: Colors.blue },
  more: { paddingVertical: Spacing.sm },
});
