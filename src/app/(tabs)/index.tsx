import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { DomeCard } from '@/components/dome-card';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { ruleAppsLabel } from '@/features/locks/model';
import { useLocks } from '@/features/locks/store';
import { useRuleStates } from '@/features/locks/sync';
import { TOOLBAR_SPACE, useBlockEditor } from '@/features/notes/block-editor';
import { dayPage, dayStatuses, dayTasks, overdueTasks } from '@/features/notes/model';
import { NotesStore, getDayPage, useNotes } from '@/features/notes/store';
import { WEEKDAYS_SHORT, addDays, dayKey, formatLongDay, formatRelativeDay, isSameDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

/** Days shown at once in the strip: few enough to be big and easy to hit. */
const STRIP_DAYS = 4;

/**
 * Each day has one page: tasks to tick (these keep the apps locked) mixed with any
 * notes for the day. Free-standing notes live on the Jegyzetek tab.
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
  const tasks = dayTasks(notes, selectedKey);
  const done = tasks.filter((t) => t.done).length;
  const overdue = isToday ? overdueTasks(notes, todayKey) : [];
  const blocks = dayPage(notes, selectedKey)?.blocks ?? [];

  const editor = useBlockEditor({
    blocks,
    read: () => getDayPage(selectedKey)?.blocks ?? [],
    write: (next) => NotesStore.setDayBlocks(selectedKey, next),
    sorted: false,
    prune: 'all',
  });

  const goToday = () => {
    setSelected(null);
    setStripShift(0);
  };

  return (
    <Screen overlay={editor.toolbar} keyboardOffset={TOOLBAR_SPACE}>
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
        <Link href="/beallitasok" asChild>
          <Pressable accessibilityRole="button" accessibilityLabel="Beállítások" style={styles.round}>
            <SettingsIcon />
          </Pressable>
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
              onPress={() => setSelected(key)}
              style={[styles.day, active && styles.dayActive, !active && isSameDay(day, today) && styles.dayToday]}>
              <AppText variant="small" color={active ? 'onAccent' : 'inkMuted'}>
                {isSameDay(day, today) ? 'Ma' : WEEKDAYS_SHORT[(day.getDay() + 6) % 7]}
              </AppText>
              <AppText variant="title" color={active ? 'onAccent' : 'ink'}>
                {day.getDate()}
              </AppText>
              <View style={[styles.dayStatus, complete && (active ? styles.dayStatusDoneActive : styles.dayStatusDone)]}>
                <AppText variant="small" color={active || complete ? 'onAccent' : 'inkMuted'}>
                  {status.total === 0 ? ' ' : complete ? 'kész' : `${status.done}/${status.total}`}
                </AppText>
              </View>
            </Pressable>
          );
        })}
        <StripArrow direction="forward" onPress={() => setStripShift(stripShift + 1)} />
      </View>

      {tasks.length === 0 ? (
        !editor.editing && (
          <DomeCard mood="resting" accessory="nightcap" size={0.5}>
            <AppText variant="heading">{isToday ? 'Szabad nap' : 'Még üres nap'}</AppText>
            <AppText color="inkMuted">
              {isToday
                ? 'Nincs mai feladat, így ma semmi sincs zárva. Ha felírsz egyet, a zárak addig zárva tartanak, amíg ki nem pipálod.'
                : 'Írd fel előre, mit kell aznap megcsinálni.'}
            </AppText>
          </DomeCard>
        )
      ) : done === tasks.length ? (
        <DomeCard mood="happy" accessory="partyhat" size={0.5}>
          <AppText variant="heading">Kész a lista!</AppText>
          <AppText color="inkMuted">
            {isToday ? `Mind a ${tasks.length} feladat kipipálva, minden zár nyitva.` : `Mind a ${tasks.length} feladat kész.`}
          </AppText>
        </DomeCard>
      ) : (
        <Progress done={done} total={tasks.length} showLocks={isToday} />
      )}

      <View style={styles.card}>
        <View style={styles.pageHead}>
          <LockGlyph />
          <AppText variant="small" color="inkMuted" style={styles.flex}>
            {isToday
              ? 'A mai teendőid. Amíg nincs mind kipipálva, a zárolt appok zárva maradnak.'
              : 'Ennek a napnak a teendői. Aznap ezek tartják zárva az appokat.'}
          </AppText>
        </View>
        {blocks.length > 0 && editor.list}
        <View style={[styles.addRow, blocks.length > 0 && styles.addRowDivided]}>
          <AddButton label="+ Feladat" primary onPress={() => editor.append('task')} />
          <AddButton label="+ Jegyzet" onPress={() => editor.append('text')} />
        </View>
      </View>

      {overdue.length > 0 && (
        <View style={styles.card}>
          <AppText variant="heading">Elmaradt ({overdue.length})</AppText>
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
            onPress={() =>
              NotesStore.moveTasksToDay(
                overdue.map((r) => ({ noteId: r.note.id, blockId: r.block.id })),
                todayKey,
              )
            }
          />
        </View>
      )}

      {!editor.editing && <PillButton label="Időzítő indítása" onPress={() => router.navigate('/idozito')} />}
    </Screen>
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

function LockGlyph() {
  return (
    <Svg width={14} height={16} viewBox="0 0 14 16">
      <Path d="M3.5 7 V5 A3.5 3.5 0 0 1 10.5 5 V7" stroke={Colors.inkMuted} strokeWidth={1.8} fill="none" />
      <Path d="M1.5 7 H12.5 V15 H1.5 Z" fill={Colors.inkMuted} />
    </Svg>
  );
}

function SettingsIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 22 22">
      <Path d="M3 6 H19 M3 16 H19" stroke={Colors.ink} strokeWidth={2} strokeLinecap="round" />
      <Circle cx={8} cy={6} r={2.6} fill={Colors.surface} stroke={Colors.ink} strokeWidth={2} />
      <Circle cx={14} cy={16} r={2.6} fill={Colors.surface} stroke={Colors.ink} strokeWidth={2} />
    </Svg>
  );
}

function Progress({ done, total, showLocks }: { done: number; total: number; showLocks: boolean }) {
  return (
    <View style={[styles.card, styles.progressCard]}>
      <View style={styles.progressTop}>
        <AppText variant="display" style={styles.progressNumber}>
          {done}
          <AppText variant="title" color="inkMuted">
            {' '}
            / {total}
          </AppText>
        </AppText>
        <AppText color="inkMuted">kész</AppText>
      </View>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${(done / total) * 100}%` }]} />
      </View>
      {showLocks && Platform.OS !== 'web' && <LockLine />}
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
  return (
    <View style={styles.lockLine}>
      <Svg width={16} height={16} viewBox="0 0 16 16">
        <Path d="M5 7 V5 A3 3 0 0 1 11 5 V7" stroke={Colors.inkMuted} strokeWidth={1.8} fill="none" />
        <Path d="M3.5 7 H12.5 V14 H3.5 Z" fill={locked.length > 0 ? Colors.pink : Colors.inkMuted} />
      </Svg>
      <AppText variant="small" color="inkMuted" style={styles.flex}>
        {locked.length > 0
          ? `${locked.map((s) => ruleAppsLabel(s.rule)).join(', ')} zárva, amíg kész a lista`
          : waiting.length > 0
            ? 'Most semmi sincs zárva'
            : 'Nincs bekapcsolt zár'}
      </AppText>
    </View>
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
  headerText: { gap: Spacing.xs, flex: 1 },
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
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: -Spacing.sm },
  arrow: { width: 24, height: 56, alignItems: 'center', justifyContent: 'center' },
  day: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingTop: Spacing.sm + 2,
    paddingBottom: Spacing.sm,
    borderRadius: Radius.card,
    backgroundColor: Colors.surface,
  },
  dayActive: { backgroundColor: Colors.blue },
  dayToday: { borderWidth: 1.5, borderColor: Colors.blue },
  dayStatus: { minHeight: 22, paddingHorizontal: 8, borderRadius: Radius.pill, justifyContent: 'center' },
  dayStatusDone: { backgroundColor: Colors.olive },
  dayStatusDoneActive: { backgroundColor: Colors.white },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.md },
  progressCard: { gap: Spacing.sm + 4 },
  progressTop: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
  progressNumber: { lineHeight: 60 },
  track: { height: 10, borderRadius: 5, backgroundColor: Colors.surfaceHigh, overflow: 'hidden' },
  bar: { height: 10, borderRadius: 5, backgroundColor: Colors.blue },
  lockLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  flex: { flex: 1 },
  pageHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  addRow: { flexDirection: 'row', gap: Spacing.sm },
  addRowDivided: { borderTopWidth: 1, borderTopColor: Colors.line, paddingTop: Spacing.md },
  addButton: {
    flex: 1,
    height: 46,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonPrimary: { backgroundColor: Colors.blue, borderColor: Colors.blue },
  pressed: { opacity: 0.75 },
  overdueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
