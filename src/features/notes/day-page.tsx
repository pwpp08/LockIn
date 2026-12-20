import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import AppBlocker from '@modules/app-blocker';

import { AppText } from '@/components/app-text';
import { Dome, type DomeAccessory, type DomeMood } from '@/components/dome';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { ruleAppsLabel } from '@/features/locks/model';
import { useLocks } from '@/features/locks/store';
import { useRuleStates } from '@/features/locks/sync';

import { TOOLBAR_SPACE, useBlockEditor } from './block-editor';
import { dayPage, dayTasks, type Note } from './model';
import { NotesStore, getDayPage } from './store';

export { TOOLBAR_SPACE };

/** The editor for one day's page: its tasks (they keep the apps locked) and any notes. */
export function useDayEditor(notes: Note[], day: string) {
  const blocks = dayPage(notes, day)?.blocks ?? [];
  return useBlockEditor({
    blocks,
    read: () => getDayPage(day)?.blocks ?? [],
    write: (next) => NotesStore.setDayBlocks(day, next),
    sorted: false,
    prune: 'all',
    background: Colors.surface,
    noteId: () => getDayPage(day)?.id,
    day,
  });
}

type Editor = ReturnType<typeof useDayEditor>;

/** The dome's looks for a day with no tasks; each day picks one, so it changes day to day. */
const FREE_DAY_LOOKS: { mood: DomeMood; accessory: DomeAccessory }[] = [
  { mood: 'resting', accessory: 'zzz' },
  { mood: 'resting', accessory: 'sleepmask' },
  { mood: 'awake', accessory: 'sunglasses' },
  { mood: 'happy', accessory: 'sprout' },
  { mood: 'resting', accessory: 'beanie' },
  { mood: 'awake', accessory: 'book' },
];

function freeDayLook(day: string) {
  let hash = 0;
  for (const ch of day) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return FREE_DAY_LOOKS[hash % FREE_DAY_LOOKS.length];
}

/** One small card for the day's state: a dome, done / total and what stays locked. */
export function DayStatus({ notes, day, isToday }: { notes: Note[]; day: string; isToday: boolean }) {
  const tasks = dayTasks(notes, day);
  const done = tasks.filter((t) => t.done).length;
  const empty = tasks.length === 0;
  const complete = !empty && done === tasks.length;
  const look = empty ? freeDayLook(day) : complete ? ({ mood: 'happy', accessory: 'partyhat' } as const) : ({ mood: 'awake', accessory: 'gradcap' } as const);

  return (
    <View style={styles.status}>
      <View style={styles.domeSlot}>
        <Dome
          width={76}
          mood={look.mood}
          accessory={look.accessory}
        />
      </View>
      <View style={styles.statusText}>
        {empty ? (
          <>
            <AppText variant="heading">{isToday ? 'Szabad nap' : 'Még üres nap'}</AppText>
            <AppText variant="small" color="inkMuted">
              {isToday ? 'Nincs mai feladat, semmi sincs zárva.' : 'Írd fel előre, mit kell aznap megcsinálni.'}
            </AppText>
          </>
        ) : (
          <>
            <AppText variant="heading">
              {complete ? 'Kész a lista!' : `${done} / ${tasks.length} kész`}
            </AppText>
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${(done / tasks.length) * 100}%`, backgroundColor: complete ? Colors.olive : Colors.blue }]} />
            </View>
            {isToday && Platform.OS !== 'web' ? (
              <LockLine />
            ) : (
              <AppText variant="small" color="inkMuted">
                {isToday ? 'Amíg nincs mind kipipálva, a zárak zárva tartanak.' : 'Aznap ezek tartják zárva az appokat.'}
              </AppText>
            )}
          </>
        )}
      </View>
    </View>
  );
}

/** "Instagram, TikTok zárva": which apps the unticked tasks keep shut. */
function LockLine() {
  const states = useRuleStates();
  const { rules } = useLocks();
  if (rules.length === 0) return null;
  const locked = states.filter((s) => s.locking);
  const waiting = states.filter((s) => !s.locking && s.rule.enabled && s.rule.packages.length > 0);
  // Saying "zárva" is only true when the phone can actually cover the app.
  const enforced =
    AppBlocker == null ||
    (AppBlocker.hasUsageAccess() && AppBlocker.canCoverApps() && AppBlocker.isMonitorRunning());
  if (locked.length > 0 && !enforced) {
    return (
      <Pressable style={styles.lockLine} onPress={() => router.push('/zarak')}>
        <AppText variant="small" color="orange" style={styles.flex} numberOfLines={2}>
          {`${locked.map((s) => ruleAppsLabel(s.rule)).join(', ')} még nincs zárva: állítsd be a Zárak fülön`}
        </AppText>
      </Pressable>
    );
  }
  return (
    <View style={styles.lockLine}>
      <Svg width={13} height={14} viewBox="0 0 16 16">
        <Path d="M5 7 V5 A3 3 0 0 1 11 5 V7" stroke={Colors.inkMuted} strokeWidth={1.8} fill="none" />
        <Path d="M3.5 7 H12.5 V14 H3.5 Z" fill={locked.length > 0 ? Colors.orange : Colors.inkMuted} />
      </Svg>
      <AppText variant="small" color="inkMuted" style={styles.flex} numberOfLines={2}>
        {locked.length > 0
          ? `${locked.map((s) => ruleAppsLabel(s.rule)).join(', ')} zárva, amíg kész a lista`
          : waiting.length > 0
            ? 'Most semmi sincs zárva'
            : 'Nincs bekapcsolt zár'}
      </AppText>
    </View>
  );
}

/** The day's lines and the two add buttons. */
export function DayLines({ editor, hasLines }: { editor: Editor; hasLines: boolean }) {
  return (
    <View style={styles.card}>
      {hasLines && editor.list}
      <View style={[styles.addRow, hasLines && styles.addRowDivided]}>
        <AddButton label="+ Feladat" primary onPress={() => editor.append('task')} />
        <AddButton label="+ Jegyzet" onPress={() => editor.append('text')} />
      </View>
    </View>
  );
}

function AddButton({ label, primary = false, onPress }: { label: string; primary?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.addButton, primary && styles.addButtonPrimary, pressed && styles.pressed]}>
      <AppText variant="bodyStrong" color={primary ? 'onAccent' : 'ink'}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  status: {
    flexDirection: 'row',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    overflow: 'hidden',
    paddingLeft: Spacing.md,
    paddingRight: Spacing.lg,
  },
  // The dome stands on the card's bottom edge: its flat base reads as a horizon only there.
  domeSlot: { justifyContent: 'flex-end', paddingTop: Spacing.lg },
  statusText: { flex: 1, gap: 6, paddingVertical: Spacing.md, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, backgroundColor: Colors.surfaceHigh, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  lockLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.md, paddingLeft: Spacing.lg, gap: Spacing.md },
  addRow: { flexDirection: 'row', gap: Spacing.sm },
  addRowDivided: { borderTopWidth: 1, borderTopColor: Colors.line, paddingTop: Spacing.md },
  addButton: {
    flex: 1,
    height: 44,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonPrimary: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  pressed: { opacity: 0.75 },
});
