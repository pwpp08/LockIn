import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Switch, View } from 'react-native';

import AppBlocker from '@modules/app-blocker';

import { AppText } from '@/components/app-text';
import { DomeCard } from '@/components/dome-card';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { ruleAppsLabel, ruleModeLabel } from '@/features/locks/model';
import { LocksStore, useLocks } from '@/features/locks/store';
import { useRuleStates, type RuleState } from '@/features/locks/sync';

type Blocker = NonNullable<typeof AppBlocker>;

const EMERGENCY_STEPS = [5, 10, 15, 20, 30];

export default function LocksScreen() {
  if (!AppBlocker) {
    return (
      <Screen>
        <AppText variant="display">Zárak</AppText>
        <DomeCard mood="awake" accessory="padlock">
          <AppText variant="heading">Csak a telefonon</AppText>
          <AppText color="inkMuted">
            Az alkalmazások zárolása az Android appban működik. Itt a gépen csak a feladataidat látod.
          </AppText>
        </DomeCard>
      </Screen>
    );
  }
  return <Locks blocker={AppBlocker} />;
}

type Setup = { service: boolean; notifications: boolean; battery: boolean };

function readSetup(blocker: Blocker): Setup {
  return {
    service: blocker.isServiceEnabled(),
    notifications: blocker.isNotificationAccessEnabled(),
    battery: blocker.isBatteryUnrestricted(),
  };
}

function Locks({ blocker }: { blocker: Blocker }) {
  const [setup, setSetup] = useState(() => readSetup(blocker));
  const [emergencies, setEmergencies] = useState(() => countThisWeek(blocker.getEmergencyLog()));
  const { settings } = useLocks();
  const states = useRuleStates();

  const refresh = useCallback(() => {
    setSetup(readSetup(blocker));
    setEmergencies(countThisWeek(blocker.getEmergencyLog()));
  }, [blocker]);

  // Coming back from Android settings or a blocked app: the switches or the log may have changed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const emergencyIndex = Math.max(0, EMERGENCY_STEPS.indexOf(settings.emergencyMinutes));
  const allSet = setup.service && setup.notifications && setup.battery;

  return (
    <Screen>
      <AppText variant="display">Zárak</AppText>

      {allSet ? (
        <View style={[styles.card, styles.row]}>
          <View style={[styles.dot, { backgroundColor: Colors.olive }]} />
          <AppText variant="bodyStrong" style={styles.flex}>
            A zárolás működik
          </AppText>
        </View>
      ) : (
        <View style={styles.card}>
          <AppText variant="heading">Még be kell állítani</AppText>
          <SetupStep
            done={setup.service}
            title="Zárolás"
            detail="Kisegítő lehetőségek → Telepített alkalmazások → „LockIn – alkalmazászár” → be."
            action="Megnyitás"
            onPress={() => blocker.openAccessibilitySettings()}
          />
          <SetupStep
            done={setup.notifications}
            title="Értesítések elrejtése"
            detail="Amíg egy app zárva van, az értesítései sem jönnek át. Kapcsold be: „LockIn – értesítések elrejtése”."
            action="Megnyitás"
            onPress={() => blocker.openNotificationAccessSettings()}
          />
          <SetupStep
            done={setup.battery}
            title="Akkumulátor: korlátlan"
            detail="Különben az Android egy idő után leállítja a háttérben."
            action="Engedélyezés"
            onPress={() => blocker.requestBatteryUnrestricted()}
          />
          {!(setup.service && setup.notifications) && (
            <AppText variant="small" color="inkMuted" style={styles.divided}>
              Ha a kapcsoló szürke és nem engedi: Alkalmazásinfó → ⋮ menü → „Korlátozott beállítások engedélyezése”,
              majd próbáld újra.
            </AppText>
          )}
          {!(setup.service && setup.notifications) && (
            <PillButton label="Alkalmazásinfó" kind="outline" onPress={() => blocker.openAppDetails()} />
          )}
        </View>
      )}

      {states.length === 0 ? (
        <DomeCard mood="awake" accessory="padlock" size={0.5}>
          <AppText variant="heading">Még nincs zár</AppText>
          <AppText color="inkMuted">
            Válaszd ki, mely appok legyenek zárva, amíg a mai lista nincs kész: reggeltől, vagy egy napi szabad
            időkeret után.
          </AppText>
        </DomeCard>
      ) : (
        <View style={styles.list}>
          {states.map((state) => (
            <RuleCard key={state.rule.id} state={state} />
          ))}
        </View>
      )}

      <PillButton label="+ Új zár" onPress={() => router.push({ pathname: '/zar/[id]', params: { id: 'uj' } })} />

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <AppText variant="bodyStrong">Feladat nélküli napon nincs zár</AppText>
            <AppText variant="small" color="inkMuted">
              Ha egy napra nincs feladat, minden app nyitva marad.
            </AppText>
          </View>
          <Switch
            value={settings.noTasksNoLock}
            onValueChange={(on) => LocksStore.setSettings({ noTasksNoLock: on })}
            trackColor={{ true: Colors.blue, false: Colors.surfaceHigh }}
            thumbColor={Colors.ink}
            accessibilityLabel="Feladat nélküli napon nincs zár"
          />
        </View>
        <View style={[styles.row, styles.divided]}>
          <View style={styles.flex}>
            <AppText variant="bodyStrong">Vészhelyzet</AppText>
            <AppText variant="small" color="inkMuted">
              10 mp várakozás után ennyi időre nyílik ki az app.
              {emergencies > 0 ? ` Ezen a héten ${emergencies}× használtad.` : ''}
            </AppText>
          </View>
          <Stepper
            label={`${settings.emergencyMinutes} perc`}
            onMinus={() => LocksStore.setSettings({ emergencyMinutes: EMERGENCY_STEPS[Math.max(0, emergencyIndex - 1)] })}
            onPlus={() =>
              LocksStore.setSettings({
                emergencyMinutes: EMERGENCY_STEPS[Math.min(EMERGENCY_STEPS.length - 1, emergencyIndex + 1)],
              })
            }
          />
        </View>
      </View>
    </Screen>
  );
}

function SetupStep({
  done,
  title,
  detail,
  action,
  onPress,
}: {
  done: boolean;
  title: string;
  detail: string;
  action: string;
  onPress(): void;
}) {
  return (
    <View style={[styles.row, styles.divided, styles.stepRow]}>
      <View style={[styles.stepMark, done && styles.stepMarkDone]}>
        {done && (
          <AppText variant="small" color="onAccent">
            ✓
          </AppText>
        )}
      </View>
      <View style={styles.flex}>
        <AppText variant="bodyStrong" color={done ? 'inkMuted' : 'ink'}>
          {title}
        </AppText>
        {!done && (
          <AppText variant="small" color="inkMuted">
            {detail}
          </AppText>
        )}
      </View>
      {!done && (
        <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.setupButton, pressed && styles.pressed]}>
          <AppText variant="small" color="onAccent">
            {action}
          </AppText>
        </Pressable>
      )}
    </View>
  );
}

function RuleCard({ state }: { state: RuleState }) {
  const { rule, locking, usedMinutes } = state;
  const left = Math.max(0, Math.ceil(rule.freeMinutes - usedMinutes));
  const status = !rule.enabled
    ? 'kikapcsolva'
    : locking
      ? 'zárva'
      : rule.mode === 'free_minutes'
        ? `${left} perc maradt`
        : 'nyitva';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={locking ? 'Zárolás alatt nem szerkeszthető' : 'Szerkesztés'}
      disabled={locking}
      onPress={() => router.push({ pathname: '/zar/[id]', params: { id: rule.id } })}
      style={({ pressed }) => [styles.card, styles.ruleCard, pressed && styles.pressed]}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <AppText variant="heading" numberOfLines={1}>
            {rule.name.trim() || ruleAppsLabel(rule)}
          </AppText>
          {rule.name.trim() !== '' && (
            <AppText variant="small" color="inkMuted" numberOfLines={1}>
              {ruleAppsLabel(rule)}
            </AppText>
          )}
        </View>
        <Switch
          value={rule.enabled}
          disabled={locking}
          onValueChange={(on) => LocksStore.setEnabled(rule.id, on)}
          trackColor={{ true: Colors.blue, false: Colors.surfaceHigh }}
          thumbColor={Colors.ink}
          accessibilityLabel={`${rule.name || ruleAppsLabel(rule)} bekapcsolva`}
        />
      </View>
      <View style={styles.row}>
        <View style={[styles.badge, locking && styles.badgeLocked]}>
          <AppText variant="small" color={locking ? 'onAccent' : 'ink'}>
            {status}
          </AppText>
        </View>
        <AppText variant="small" color="inkMuted" style={styles.flex} numberOfLines={2}>
          {locking ? 'Zárolás alatt nem szerkeszthető' : ruleModeLabel(rule)}
        </AppText>
      </View>
    </Pressable>
  );
}

function Stepper({ label, onMinus, onPlus }: { label: string; onMinus(): void; onPlus(): void }) {
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel="Kevesebb" onPress={onMinus} style={styles.stepButton}>
        <AppText variant="heading">−</AppText>
      </Pressable>
      <AppText variant="bodyStrong" style={styles.stepValue}>
        {label}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Több" onPress={onPlus} style={styles.stepButton}>
        <AppText variant="heading">+</AppText>
      </Pressable>
    </View>
  );
}

function countThisWeek(log: number[]): number {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return log.filter((t) => t >= monday.getTime()).length;
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.md },
  ruleCard: { padding: Spacing.md + 4, gap: Spacing.sm },
  pressed: { opacity: 0.8 },
  list: { gap: Spacing.sm + 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  divided: { borderTopWidth: 1, borderTopColor: Colors.line, paddingTop: Spacing.md },
  dot: { width: 12, height: 12, borderRadius: 6 },
  flex: { flex: 1 },
  badge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: Radius.pill, backgroundColor: Colors.surfaceHigh },
  badgeLocked: { backgroundColor: Colors.pink },
  stepRow: { alignItems: 'flex-start' },
  stepMark: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepMarkDone: { backgroundColor: Colors.olive, borderColor: Colors.olive },
  setupButton: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Colors.blue,
    justifyContent: 'center',
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: { minWidth: 58, textAlign: 'center' },
});
