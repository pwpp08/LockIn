import { router } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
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
import { AppIconStack } from '@/features/locks/app-icon';
import { loadJson, saveJson } from '@/lib/kv';

type Blocker = NonNullable<typeof AppBlocker>;

const EMERGENCY_STEPS = [5, 10, 15, 20, 30];
const USAGE_TRIED_KEY = 'locks.usageTried.v1';

/** The names Android settings use, in the phone's language (Hungarian or English). */
const SWITCH_LABELS = deviceIsHungarian()
  ? {
      usage: 'Használati adatokhoz való hozzáférés engedélyezése',
      overlay: 'Megjelenítés más alkalmazások felett',
      restricted: 'Korlátozott beállítások engedélyezése',
    }
  : {
      usage: 'Permit access to app usage data',
      overlay: 'Allow display over other apps',
      restricted: 'Allow restricted settings',
    };

function deviceIsHungarian(): boolean {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('hu');
  } catch {
    return false;
  }
}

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

type Setup = { usage: boolean; overlay: boolean; battery: boolean; dnd: boolean };

function readSetup(blocker: Blocker): Setup {
  return {
    usage: blocker.hasUsageAccess(),
    overlay: blocker.canCoverApps(),
    battery: blocker.isBatteryUnrestricted(),
    dnd: blocker.hasDndAccess(),
  };
}

function Locks({ blocker }: { blocker: Blocker }) {
  const [setup, setSetup] = useState(() => readSetup(blocker));
  const [emergencies, setEmergencies] = useState(() => countThisWeek(blocker.getEmergencyLog()));
  // Once Usage access was opened and is still off, Android most likely blocked it as a restricted setting.
  const [usageTried, setUsageTried] = useState(() => loadJson<boolean>(USAGE_TRIED_KEY) === true);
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
  // Settings that would open a lock are frozen while one holds, like the rules themselves.
  const anyLocking = states.some((s) => s.locking);
  const allSet = setup.usage && setup.overlay && setup.battery;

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
            done={setup.usage}
            title="Használati hozzáférés"
            detail="Ebből látja a LockIn, melyik app van előtérben."
            toggleLabel={SWITCH_LABELS.usage}
            action="Megnyitás"
            onPress={() => {
              setUsageTried(true);
              saveJson(USAGE_TRIED_KEY, true);
              blocker.openUsageAccessSettings();
            }}>
            <RestrictedHelp open={usageTried} onOpenAppInfo={() => blocker.openAppDetails()} />
          </SetupStep>
          <SetupStep
            done={setup.overlay}
            title="Megjelenítés más appok felett"
            detail="Ezzel tudja a LockIn letakarni a zárolt appot."
            toggleLabel={SWITCH_LABELS.overlay}
            action="Megnyitás"
            onPress={() => blocker.openOverlaySettings()}
          />
          <SetupStep
            done={setup.battery}
            title="Akkumulátor: korlátlan"
            detail="Különben az Android egy idő után leállítja a háttérben."
            action="Engedélyezés"
            onPress={() => blocker.requestBatteryUnrestricted()}
          />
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
              {anyLocking ? 'Amíg valami zárva van, nem módosítható.' : 'Ha egy napra nincs feladat, minden app nyitva marad.'}
            </AppText>
          </View>
          <Switch
            value={settings.noTasksNoLock}
            disabled={anyLocking}
            onValueChange={(on) => LocksStore.setSettings({ noTasksNoLock: on })}
            trackColor={{ true: Colors.blue, false: Colors.surfaceHigh }}
            thumbColor={Colors.ink}
            accessibilityLabel="Feladat nélküli napon nincs zár"
          />
        </View>
        <View style={[styles.row, styles.divided]}>
          <View style={styles.flex}>
            <AppText variant="bodyStrong">Ne zavarjanak, amíg zár van</AppText>
            <AppText variant="small" color="inkMuted">
              Bekapcsolja a „Ne zavarjanak” módot, amíg egy app zárva van. Minden app értesítését elnémítja, nem csak
              a zároltakét; a kivételeid (pl. kedvenc hívók) továbbra is átjönnek.
            </AppText>
          </View>
          <Switch
            value={settings.dndWhileLocked}
            onValueChange={(on) => {
              LocksStore.setSettings({ dndWhileLocked: on });
              if (on && !setup.dnd) blocker.openDndAccessSettings();
            }}
            trackColor={{ true: Colors.blue, false: Colors.surfaceHigh }}
            thumbColor={Colors.ink}
            accessibilityLabel="Ne zavarjanak, amíg zár van"
          />
        </View>
        {settings.dndWhileLocked && !setup.dnd && (
          <View style={styles.divided}>
            <AppText variant="small" color="inkMuted">
              Ehhez engedélyezd a LockIn számára a „Ne zavarjanak” hozzáférést.
            </AppText>
            <PillButton label="Engedélyezés" kind="outline" onPress={() => blocker.openDndAccessSettings()} />
          </View>
        )}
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
            onPlus={() => {
              // A longer way out can't be set in the middle of a lock.
              if (anyLocking) return;
              LocksStore.setSettings({
                emergencyMinutes: EMERGENCY_STEPS[Math.min(EMERGENCY_STEPS.length - 1, emergencyIndex + 1)],
              });
            }}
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
  toggleLabel,
  action,
  onPress,
  children,
}: {
  done: boolean;
  title: string;
  detail: string;
  /** The switch to turn on in Android settings, shown as it looks there. */
  toggleLabel?: string;
  action: string;
  onPress(): void;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.divided, styles.stepBlock]}>
      <View style={[styles.row, styles.stepRow]}>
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
      {!done && toggleLabel && (
        <View style={styles.stepBody}>
          <AppText variant="small" color="inkMuted">
            A gomb a LockIn saját oldalát nyitja meg. Ott ezt az egy kapcsolót kapcsold be, aztán lépj vissza:
          </AppText>
          <TogglePreview label={toggleLabel} />
        </View>
      )}
      {!done && children}
    </View>
  );
}

/** What the switch looks like in Android settings, so it's easy to spot there. */
function TogglePreview({ label }: { label: string }) {
  return (
    <View style={styles.preview} accessibilityLabel={`Kapcsold be: ${label}`}>
      <AppText variant="small" style={styles.flex}>
        {label}
      </AppText>
      <View style={styles.previewTrack}>
        <View style={styles.previewThumb} />
      </View>
    </View>
  );
}

/** Sideloaded apps get "App was denied access" for Usage access until restricted settings are allowed. */
function RestrictedHelp({ open: tried, onOpenAppInfo }: { open: boolean; onOpenAppInfo(): void }) {
  const [asked, setOpen] = useState(false);
  const open = tried || asked;

  if (!open) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.stepBody}>
        <AppText variant="small" color="blue">
          Szürke a kapcsoló, vagy „App was denied access” jön? →
        </AppText>
      </Pressable>
    );
  }
  return (
    <View style={[styles.stepBody, styles.help]}>
      <AppText variant="bodyStrong">Szürke a kapcsoló?</AppText>
      <AppText variant="small" color="inkMuted">
        Az Android a nem Play Áruházból telepített appoknak elsőre letiltja ezt. Egyszer kell feloldani:
      </AppText>
      {[
        'Nyomd meg lent az „Alkalmazásinfó” gombot.',
        `Jobb felül a ⋮ menüben válaszd: „${SWITCH_LABELS.restricted}”, és erősítsd meg.`,
        'Gyere vissza, és nyomd meg újra a Megnyitás gombot: most már be tudod kapcsolni.',
      ].map((text, i) => (
        <View key={i} style={styles.helpStep}>
          <AppText variant="small" color="blue" style={styles.helpNum}>
            {i + 1}.
          </AppText>
          <AppText variant="small" style={styles.flex}>
            {text}
          </AppText>
        </View>
      ))}
      <AppText variant="small" color="inkMuted">
        Ha nincs ilyen menüpont, előbb próbáld meg egyszer bekapcsolni a Megnyitás gombbal: a menüpont csak az
        elutasítás után jelenik meg.
      </AppText>
      <PillButton label="Alkalmazásinfó" kind="outline" onPress={onOpenAppInfo} />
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
        <AppIconStack packages={rule.packages} names={rule.appNames} />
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
  badgeLocked: { backgroundColor: Colors.orange },
  stepRow: { alignItems: 'flex-start' },
  stepBlock: { gap: Spacing.sm },
  stepBody: { marginLeft: 24 + Spacing.sm, gap: Spacing.sm },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.blue,
  },
  previewTrack: {
    width: 40,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.blue,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 3,
  },
  previewThumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: Colors.onAccent },
  help: { backgroundColor: Colors.blueMist, borderRadius: 16, padding: Spacing.md },
  helpStep: { flexDirection: 'row', gap: 6 },
  helpNum: { width: 16 },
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
