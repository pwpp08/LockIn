import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Colors, Spacing } from '@/constants/theme';
import { formatMinutes } from '@/features/timer/model';
import { WEEKDAYS_SHORT } from '@/lib/dates';

import type { StudyStats } from './study-log';

const CHART_HEIGHT = 160;
const HOUR = 3_600_000;
/** Past days: quieter than today's blue, still easy to see on the card. */
const PAST_BAR = '#728290';

/** One bar per day; the dashed line is the daily average. Today is the last bar. */
export function StudyChart({ stats }: { stats: StudyStats }) {
  const { days, averageMs } = stats;
  const few = days.length <= 7;
  const max = Math.max(HOUR, ...days.map((d) => d.ms));
  // A round top for the scale: whole hours, so the gridline label is easy to read.
  const top = Math.ceil(max / HOUR) * HOUR;
  const avgY = (averageMs / top) * CHART_HEIGHT;

  return (
    <View style={styles.wrap}>
      <View style={styles.scaleRow}>
        <AppText variant="small" color="inkMuted" style={styles.flex}>
          {Math.round(top / HOUR)} óra
        </AppText>
        {averageMs > 0 && (
          <View style={styles.legend}>
            <View style={styles.legendDash} />
            <AppText variant="small" color="olive">
              átlag {formatMinutes(averageMs / 60_000)}
            </AppText>
          </View>
        )}
      </View>
      <View style={styles.plot}>
        <View style={[styles.gridline, { bottom: CHART_HEIGHT }]} />
        <View style={[styles.gridline, { bottom: 0 }]} />
        {averageMs > 0 && (
          <View style={[styles.avgLine, { bottom: avgY }]} accessibilityElementsHidden importantForAccessibility="no" />
        )}
        <View style={[styles.bars, { gap: few ? Spacing.sm : 2 }]}>
          {days.map((d, i) => {
            const today = i === days.length - 1;
            const h = d.ms > 0 ? Math.max(3, (d.ms / top) * CHART_HEIGHT) : 0;
            return (
              <View
                key={d.key}
                style={styles.barSlot}
                accessible
                accessibilityLabel={`${d.date.getMonth() + 1}. ${d.date.getDate()}.: ${formatMinutes(d.ms / 60_000)}`}>
                {few && d.ms >= 60_000 && (
                  <AppText variant="small" color="ink" style={styles.value} numberOfLines={1}>
                    {formatMinutes(d.ms / 60_000)}
                  </AppText>
                )}
                <View
                  style={[
                    styles.bar,
                    { height: h, borderRadius: few ? 8 : 3 },
                    { backgroundColor: today ? Colors.blue : PAST_BAR },
                  ]}
                />
              </View>
            );
          })}
        </View>
      </View>
      <View style={[styles.labels, { gap: few ? Spacing.sm : 2 }]}>
        {days.map((d, i) => {
          const today = i === days.length - 1;
          const label = few
            ? today
              ? 'Ma'
              : WEEKDAYS_SHORT[(d.date.getDay() + 6) % 7]
            : today || d.date.getDate() % 5 === 0
              ? String(d.date.getDate())
              : '';
          return (
            <AppText
              key={d.key}
              variant="small"
              color={today ? 'ink' : 'inkMuted'}
              numberOfLines={1}
              style={[styles.label, !few && styles.labelTiny]}>
              {label}
            </AppText>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  scaleRow: { flexDirection: 'row', alignItems: 'center' },
  plot: { height: CHART_HEIGHT, marginTop: Spacing.md },
  gridline: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: Colors.line },
  avgLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 0,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.olive,
    zIndex: 2,
  },
  flex: { flex: 1 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDash: { width: 16, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.olive },
  bars: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end' },
  barSlot: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  bar: { width: '100%', maxWidth: 40 },
  value: { fontSize: 11, marginBottom: 2 },
  labels: { flexDirection: 'row' },
  label: { flex: 1, textAlign: 'center' },
  labelTiny: { fontSize: 10, overflow: 'visible' },
});
