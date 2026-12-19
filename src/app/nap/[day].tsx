import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { DayLines, DayStatus, TOOLBAR_SPACE, useDayEditor } from '@/features/notes/day-page';
import { DayTimeline } from '@/features/notes/day-timeline';
import { dayPage } from '@/features/notes/model';
import { useNotes } from '@/features/notes/store';
import { dayKey, formatLongDay, formatRelativeDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

/** One day opened from the calendar: the same page as on Ma, for any date. */
export default function DayScreen() {
  const { day } = useLocalSearchParams<{ day: string }>();
  const today = useToday();
  const notes = useNotes();
  const editor = useDayEditor(notes, day);
  const hasLines = (dayPage(notes, day)?.blocks.length ?? 0) > 0;
  const relative = formatRelativeDay(day, today);

  return (
    <Screen withTabBar={false} overlay={editor.overlay} keyboardOffset={TOOLBAR_SPACE}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Vissza" onPress={() => router.back()} hitSlop={6} style={styles.back}>
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path d="M14 5 L7 12 L14 19" stroke={Colors.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Pressable>
        <View style={styles.flex}>
          <AppText variant="small" color="inkMuted">
            {formatLongDay(parseDayKey(day))}
          </AppText>
          <AppText variant="title">{relative.charAt(0).toUpperCase() + relative.slice(1)}</AppText>
        </View>
      </View>
      {!editor.editing && <DayStatus notes={notes} day={day} isToday={day === dayKey(today)} />}
      <DayLines editor={editor} hasLines={hasLines} />
      <DayTimeline notes={notes} day={day} isToday={day === dayKey(today)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  back: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
