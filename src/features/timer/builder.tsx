import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { SortableList } from '@/components/sortable-list';
import { SwipeToDelete, closeSwipedRow } from '@/components/swipe-to-delete';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { useStudyLog } from '@/features/stats/study-log';
import { ChainStrip } from '@/features/timer/chain-strip';
import {
  KIND_LABEL,
  MAX_MINUTES,
  MIN_MINUTES,
  formatMinutes,
  formatTimeOfDay,
  newSegment,
  totalMinutes,
  type Segment,
  type Template,
} from '@/features/timer/model';
import type { TimerApi } from '@/features/timer/timer-store';
import { confirmAction } from '@/lib/confirm';
import { dayKey } from '@/lib/dates';

export function TimerBuilder({ timer }: { timer: TimerApi }) {
  const { draft, setDraft, templates, activeTemplate } = timer;
  const total = totalMinutes(draft);
  const study = totalMinutes(draft, 'study');
  const [now, setNow] = useState(() => Date.now());
  useFocusEffect(
    useCallback(() => {
      const tick = () => setNow(Date.now());
      tick();
      const id = setInterval(tick, 30_000);
      return () => clearInterval(id);
    }, []),
  );
  const endsAt = new Date(now + total * 60_000);

  // Leaving the tab slides a swiped row back, so Back isn't held by a hidden row.
  useFocusEffect(useCallback(() => closeSwipedRow, []));

  const update = (id: string, change: Partial<Segment>) =>
    setDraft(draft.map((s) => (s.id === id ? { ...s, ...change } : s)));

  const deleteTemplate = (template: Template) =>
    confirmAction(
      'Törlöd a sablont?',
      `„${template.name.trim() || 'Névtelen sablon'}” törlődik. A most összerakott körök maradnak.`,
      'Törlés',
      () => timer.deleteTemplate(template.id),
    );

  return (
    <>
      <AppText variant="display">Időzítő</AppText>
      <TodayStudy />

      <View style={styles.card}>
        {activeTemplate && (
          <View style={styles.templateHeader}>
            <View style={styles.templateNameRow}>
              <TextInput
                key={activeTemplate.id}
                value={activeTemplate.name}
                onChangeText={(name) => timer.renameTemplate(activeTemplate.id, name)}
                placeholder="Sablon neve"
                placeholderTextColor={Colors.inkMuted}
                autoFocus={activeTemplate.name === ''}
                returnKeyType="done"
                style={[Type.heading, styles.templateName]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sablon törlése"
                onPress={() => deleteTemplate(activeTemplate)}
                hitSlop={8}
                style={styles.iconButton}>
                <Svg width={20} height={20} viewBox="0 0 24 24">
                  <Path
                    d="M4 7 H20 M10 7 V4.5 H14 V7 M6.5 7 L7.5 20 H16.5 L17.5 7"
                    stroke={Colors.inkMuted}
                    strokeWidth={2}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </Pressable>
            </View>
            <AppText variant="small" color="inkMuted">
              A változások ebbe a sablonba mentődnek.{' '}
              <AppText variant="small" color="blue" onPress={timer.closeTemplate} suppressHighlighting>
                Bezárás
              </AppText>
            </AppText>
          </View>
        )}

        {draft.length === 0 && (
          <AppText color="inkMuted" style={styles.emptyHint}>
            Adj hozzá egy tanulós vagy szünet kört.
          </AppText>
        )}
        <SortableList
          items={draft}
          keyOf={(segment) => segment.id}
          gap={Spacing.sm}
          onReorder={setDraft}
          renderItem={(segment, handle) => (
            <SwipeToDelete
              label={`${segment.name?.trim() || KIND_LABEL[segment.kind]} törlése`}
              onDelete={() => timer.removeSegment(segment.id)}>
              <SegmentRow
                segment={segment}
                handle={handle}
                onName={(name) => update(segment.id, { name })}
                onMinutes={(minutes) => update(segment.id, { minutes })}
              />
            </SwipeToDelete>
          )}
        />
        <View style={styles.addRow}>
          <PillButton label="+ Tanulás" kind="outline" style={styles.flex} onPress={() => setDraft([...draft, newSegment('study')])} />
          <PillButton label="+ Szünet" kind="outline" style={styles.flex} onPress={() => setDraft([...draft, newSegment('break')])} />
        </View>
      </View>

      {draft.length > 0 && (
        <View style={styles.section}>
          <ChainStrip segments={draft} />
          <AppText color="inkMuted" style={styles.summary}>
            {formatMinutes(total)} összesen, ebből {formatMinutes(study)} tanulás · ha most indítod, {formatTimeOfDay(endsAt)}-kor végzel
          </AppText>
        </View>
      )}

      <View style={styles.section}>
        <AppText variant="small" color="inkMuted">
          SABLONOK
        </AppText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templates}>
          {templates.map((t) => {
            const active = t.id === activeTemplate?.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => (active ? timer.closeTemplate() : timer.openTemplate(t.id))}
                style={({ pressed }) => [styles.template, active && styles.templateActive, pressed && styles.pressed]}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {t.name.trim() || 'Névtelen sablon'}
                </AppText>
                <AppText variant="small" color="inkMuted">
                  {formatMinutes(totalMinutes(t.segments))}
                </AppText>
                <ChainStrip segments={t.segments} height={8} />
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Új sablon a mostani körökből"
            disabled={draft.length === 0}
            onPress={timer.createTemplate}
            style={({ pressed }) => [styles.template, styles.newTemplate, pressed && styles.pressed, draft.length === 0 && styles.disabled]}>
            <AppText variant="title" color="inkMuted">
              +
            </AppText>
            <AppText variant="small" color="inkMuted">
              {templates.length === 0 ? 'Mentés sablonként' : 'Új sablon'}
            </AppText>
          </Pressable>
        </ScrollView>
      </View>
    </>
  );
}

/** Today's study so far; tapping it opens the daily statistics. */
function TodayStudy() {
  const log = useStudyLog();
  const ms = log[dayKey(new Date())] ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/statisztika')}
      style={({ pressed }) => [styles.todayStudy, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <AppText variant="small" color="inkMuted">
          Ma tanultál
        </AppText>
        <AppText variant="heading">{ms >= 60_000 ? formatMinutes(ms / 60_000) : '0 p'}</AppText>
      </View>
      <AppText variant="small" color="blue">
        Statisztika ›
      </AppText>
    </Pressable>
  );
}

function SegmentRow({
  segment,
  handle,
  onName,
  onMinutes,
}: {
  segment: Segment;
  handle: ReactNode;
  onName(name: string): void;
  onMinutes(minutes: number): void;
}) {
  const step = segment.minutes < 15 ? (segment.minutes < 10 ? 1 : 5) : segment.minutes < 60 ? 5 : 15;
  const isStudy = segment.kind === 'study';
  const clamp = (m: number) => Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, m));

  return (
    <View style={styles.row}>
      {handle}
      <View style={[styles.kindMark, { backgroundColor: isStudy ? Colors.blue : Colors.olive }]} />
      <TextInput
        value={segment.name ?? ''}
        onChangeText={onName}
        placeholder={KIND_LABEL[segment.kind]}
        placeholderTextColor={Colors.inkMuted}
        accessibilityLabel={`${KIND_LABEL[segment.kind]} kör neve`}
        returnKeyType="done"
        maxLength={40}
        style={[Type.bodyStrong, styles.name]}
      />
      <RoundButton label="−" accessibilityLabel="Kevesebb" onPress={() => onMinutes(clamp(segment.minutes - step))} />
      <AppText variant="heading" style={styles.minutes} adjustsFontSizeToFit numberOfLines={1}>
        {formatMinutes(segment.minutes)}
      </AppText>
      <RoundButton label="+" accessibilityLabel="Több" onPress={() => onMinutes(clamp(segment.minutes + step))} />
    </View>
  );
}

function RoundButton({ label, accessibilityLabel, onPress }: { label: string; accessibilityLabel: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.round, pressed && styles.pressed]}>
      <AppText variant="heading">{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.sm },
  templates: { gap: Spacing.sm },
  template: {
    width: 150,
    gap: 6,
    padding: Spacing.md,
    borderRadius: Radius.card,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  templateActive: { borderColor: Colors.blue },
  newTemplate: {
    width: 120,
    alignItems: 'center',
    justifyContent: 'center',
    borderStyle: 'dashed',
    borderColor: Colors.line,
    backgroundColor: 'transparent',
  },
  disabled: { opacity: 0.4 },
  todayStudy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
  },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.md, gap: Spacing.sm },
  templateHeader: { gap: 2, paddingHorizontal: Spacing.xs, paddingBottom: Spacing.sm },
  templateNameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  templateName: { flex: 1, color: Colors.ink, padding: 0 },
  iconButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  emptyHint: { padding: Spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.bg,
    borderRadius: Radius.pill,
    paddingVertical: 6,
    paddingLeft: 0,
    paddingRight: 6,
  },
  kindMark: { width: 6, height: 30, borderRadius: 3 },
  // minWidth 0: a browser input is otherwise wide enough to push the minute buttons off a phone screen.
  name: { flex: 1, minWidth: 0, color: Colors.ink, paddingVertical: 6, paddingHorizontal: Spacing.sm },
  minutes: { width: 58, textAlign: 'center' },
  round: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  summary: { textAlign: 'center' },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
});
