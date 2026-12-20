import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import AppBlocker, { type LaunchableApp } from '@modules/app-blocker';

import { AppText } from '@/components/app-text';
import { CheckBox } from '@/components/check-box';
import { PillButton } from '@/components/pill-button';
import { Colors, MaxContentWidth, Radius, Spacing, Type } from '@/constants/theme';
import { confirmAction } from '@/lib/confirm';

import { AppIcon } from './app-icon';
import { minutesOfDay, type LockMode, type LockRule } from './model';
import { LocksStore, useLocks } from './store';
import { useRuleStates } from './sync';

const SHOWN_APPS = 80;

export function RuleEditor({ id }: { id: string }) {
  const { rules } = useLocks();
  const existing = rules.find((r) => r.id === id);
  const locking = useRuleStates().some((s) => s.rule.id === id && s.locking);
  // The draft starts from the saved rule (or a new one) and is only stored on "Mentés".
  const [rule, setRule] = useState<LockRule>(() => existing ?? LocksStore.draft());

  if (locking) {
    return (
      <Shell title="Zár szerkesztése">
        <AppText color="inkMuted">
          Ez a zár most zárva tart. Amíg nincs kész a mai lista, nem lehet szerkeszteni vagy törölni, különben egy
          koppintás lenne a kiút.
        </AppText>
      </Shell>
    );
  }

  const change = (patch: Partial<LockRule>) => setRule({ ...rule, ...patch });
  const save = () => {
    LocksStore.save({ ...rule, name: rule.name.trim() });
    router.back();
  };
  const remove = () =>
    confirmAction('Törlöd ezt a zárat?', 'Az appjai többé nem lesznek zárva.', 'Törlés', () => {
      LocksStore.remove(rule.id);
      router.back();
    });

  return (
    <Shell title={existing ? 'Zár szerkesztése' : 'Új zár'}>
      <View style={styles.section}>
        <AppText variant="small" color="inkMuted">
          NÉV (NEM KÖTELEZŐ)
        </AppText>
        <TextInput
          value={rule.name}
          onChangeText={(name) => change({ name })}
          placeholder="pl. Közösségi média"
          placeholderTextColor={Colors.inkMuted}
          style={[Type.body, styles.input]}
        />
      </View>

      <View style={styles.section}>
        <AppText variant="small" color="inkMuted">
          MIKOR ZÁRJON?
        </AppText>
        <View style={styles.segmented}>
          <Segment label="Reggeltől" active={rule.mode === 'from_time'} onPress={() => change({ mode: 'from_time' as LockMode })} />
          <Segment
            label="Szabad percek után"
            active={rule.mode === 'free_minutes'}
            onPress={() => change({ mode: 'free_minutes' as LockMode })}
          />
        </View>
        <View style={styles.card}>
          {rule.mode === 'from_time' ? (
            <>
              <AppText color="inkMuted">Ettől az időponttól zárva, amíg minden mai feladat kész.</AppText>
              <Stepper
                value={rule.startTime.replace(/^0/, '')}
                onMinus={() => change({ startTime: shiftTime(rule.startTime, -30) })}
                onPlus={() => change({ startTime: shiftTime(rule.startTime, 30) })}
              />
            </>
          ) : (
            <>
              <AppText color="inkMuted">
                Ennyi percet használhatod naponta (az appjai együtt), utána zárva, amíg minden mai feladat kész.
              </AppText>
              <Stepper
                value={`${rule.freeMinutes} perc`}
                onMinus={() => change({ freeMinutes: Math.max(5, rule.freeMinutes - (rule.freeMinutes > 60 ? 15 : 5)) })}
                onPlus={() => change({ freeMinutes: Math.min(240, rule.freeMinutes + (rule.freeMinutes >= 60 ? 15 : 5)) })}
              />
            </>
          )}
        </View>
      </View>

      <AppPicker rule={rule} onChange={change} />

      <PillButton label="Mentés" disabled={rule.packages.length === 0} onPress={save} style={styles.save} />
      {existing && <PillButton label="Zár törlése" kind="outline" onPress={remove} />}
    </Shell>
  );
}

function AppPicker({ rule, onChange }: { rule: LockRule; onChange(patch: Partial<LockRule>): void }) {
  const [apps] = useState<LaunchableApp[]>(() => AppBlocker?.getLaunchableApps() ?? []);
  const [query, setQuery] = useState('');
  const selected = new Set(rule.packages);

  const q = query.trim().toLowerCase();
  // Picked apps first, so they stay visible while searching for more.
  const matches = apps
    .filter((app) => q === '' || app.label.toLowerCase().includes(q))
    .sort((a, b) => Number(selected.has(b.packageName)) - Number(selected.has(a.packageName)));

  const toggle = (app: LaunchableApp) => {
    if (selected.has(app.packageName)) {
      onChange({ packages: rule.packages.filter((p) => p !== app.packageName) });
    } else {
      onChange({
        packages: [...rule.packages, app.packageName],
        appNames: { ...rule.appNames, [app.packageName]: app.label },
      });
    }
  };

  return (
    <View style={styles.section}>
      <AppText variant="small" color="inkMuted">
        APPOK ({rule.packages.length} KIVÁLASZTVA)
      </AppText>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Keresés…"
        placeholderTextColor={Colors.inkMuted}
        style={[Type.body, styles.input]}
      />
      <View style={styles.card}>
        {matches.slice(0, SHOWN_APPS).map((app) => (
          <Pressable key={app.packageName} onPress={() => toggle(app)} style={styles.appRow}>
            <CheckBox checked={selected.has(app.packageName)} onToggle={() => toggle(app)} label={app.label} size={24} />
            <AppIcon packageName={app.packageName} label={app.label} size={28} />
            <AppText style={styles.flex} numberOfLines={1}>
              {app.label}
            </AppText>
          </Pressable>
        ))}
        {matches.length > SHOWN_APPS && (
          <AppText variant="small" color="inkMuted">
            Még {matches.length - SHOWN_APPS} app: keress rá a nevére.
          </AppText>
        )}
        {matches.length === 0 && <AppText color="inkMuted">Nincs ilyen app.</AppText>}
      </View>
    </View>
  );
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView
        bottomOffset={Spacing.lg}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.xl }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Vissza" onPress={() => router.back()} style={styles.back}>
            <Svg width={24} height={24} viewBox="0 0 24 24">
              <Path d="M14 5 L7 12 L14 19" stroke={Colors.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Pressable>
          <AppText variant="title" style={styles.flex}>
            {title}
          </AppText>
        </View>
        {children}
      </KeyboardAwareScrollView>
    </View>
  );
}

function Segment({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.segment, active && styles.segmentActive]}>
      <AppText variant="bodyStrong" color={active ? 'onAccent' : 'ink'}>
        {label}
      </AppText>
    </Pressable>
  );
}

function Stepper({ value, onMinus, onPlus }: { value: string; onMinus(): void; onPlus(): void }) {
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel="Kevesebb" onPress={onMinus} style={styles.stepButton}>
        <AppText variant="title">−</AppText>
      </Pressable>
      <AppText variant="title" style={styles.stepValue}>
        {value}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Több" onPress={onPlus} style={styles.stepButton}>
        <AppText variant="title">+</AppText>
      </Pressable>
    </View>
  );
}

function shiftTime(time: string, delta: number): string {
  const total = (minutesOfDay(time) + delta + 24 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  back: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  section: { gap: Spacing.sm },
  input: {
    color: Colors.ink,
    backgroundColor: Colors.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    height: 50,
  },
  segmented: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: Radius.pill, backgroundColor: Colors.surface },
  segment: { flex: 1, minHeight: 44, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: Colors.blue },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.md },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.lg },
  stepButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 120, textAlign: 'center' },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 32 },
  save: { minHeight: 58 },
});
