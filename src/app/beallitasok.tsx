import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';

import AppBlocker from '@modules/app-blocker';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { Chip } from '@/features/notes/block-editor';
import {
  SOUND_LABEL,
  VIBRATION_LABEL,
  setAlert,
  testAlert,
  useAlertSettings,
  type AlertSound,
  type AlertVibration,
} from '@/features/timer/alerts';
import { KIND_LABEL, type SegmentKind } from '@/features/timer/model';
import {
  canSelfUpdate,
  checkForUpdate,
  currentVersion,
  installRelease,
  setAutoUpdate,
  useAutoUpdate,
  useUpdateState,
} from '@/features/update/updater';
import { syncNow, useSyncStatus } from '@/features/sync/engine';
import { useAuth } from '@/lib/auth';

export default function SettingsScreen() {
  return (
    <Screen withTabBar={false}>
      <View style={styles.header}>
        <AppText variant="title" style={styles.title}>
          Beállítások
        </AppText>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.close}>
          <AppText variant="bodyStrong" color="bg">
            ✕
          </AppText>
        </Pressable>
      </View>
      {Platform.OS === 'android' && AppBlocker && <AlertsCard />}
      {canSelfUpdate && <UpdateCard />}
      <SyncCard />
    </Screen>
  );
}

const SOUNDS: AlertSound[] = ['none', 'chime', 'alarm'];
const VIBRATIONS: AlertVibration[] = ['off', 'short', 'long'];

/** What the phone does when a study or break segment's time is up. */
function AlertsCard() {
  const alerts = useAlertSettings();
  return (
    <View style={styles.card}>
      <AppText variant="heading">Időzítő jelzése</AppText>
      <AppText variant="small" color="inkMuted">
        Ez szól, amikor letelik egy kör, akkor is, ha a telefon le van zárva. Az Ébresztő néma módban is szól.
      </AppText>
      {(['study', 'break'] as SegmentKind[]).map((kind) => (
        <View key={kind} style={[styles.group, styles.divided]}>
          <View style={styles.row}>
            <AppText variant="bodyStrong" style={styles.flex}>
              {KIND_LABEL[kind]} vége
            </AppText>
            <Pressable accessibilityRole="button" onPress={() => testAlert(kind)} hitSlop={6} style={styles.smallButton}>
              <AppText variant="small">Kipróbálás</AppText>
            </Pressable>
          </View>
          <View style={styles.row}>
            <AppText variant="small" color="inkMuted" style={styles.label}>
              Hang
            </AppText>
            {SOUNDS.map((sound) => (
              <Chip key={sound} label={SOUND_LABEL[sound]} active={alerts[kind].sound === sound} onPress={() => setAlert(kind, { sound })} />
            ))}
          </View>
          <View style={styles.row}>
            <AppText variant="small" color="inkMuted" style={styles.label}>
              Rezgés
            </AppText>
            {VIBRATIONS.map((vibrate) => (
              <Chip
                key={vibrate}
                label={VIBRATION_LABEL[vibrate]}
                active={alerts[kind].vibrate === vibrate}
                onPress={() => setAlert(kind, { vibrate })}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** Newer versions come from GitHub; the phone downloads and installs them. */
function UpdateCard() {
  const state = useUpdateState();
  const auto = useAutoUpdate();

  // Back from "Install unknown apps": carry on with the install if it's now allowed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && state.kind === 'permission' && AppBlocker?.canInstallPackages()) installRelease(state.release);
    });
    return () => sub.remove();
  }, [state]);

  const busy = state.kind === 'checking' || state.kind === 'downloading';
  let status = `Jelenlegi verzió: ${currentVersion()}`;
  if (state.kind === 'checking') status = 'Keresés…';
  if (state.kind === 'latest') status = `A legfrissebb verzió van fent (${currentVersion()}).`;
  if (state.kind === 'available') status = `Új verzió: ${state.release.version} (most: ${currentVersion()})`;
  if (state.kind === 'downloading') status = `Letöltés… ${Math.round(state.progress * 100)}%`;
  if (state.kind === 'permission') status = 'Engedélyezd: „Ismeretlen alkalmazások telepítése” → LockIn, aztán gyere vissza.';
  if (state.kind === 'installing') status = 'Telepítés: kövesd az Android ablakát.';
  if (state.kind === 'error') status = `Nem sikerült: ${state.message}`;

  return (
    <View style={styles.card}>
      <AppText variant="heading">Frissítés</AppText>
      <AppText color={state.kind === 'error' ? 'danger' : 'inkMuted'}>{status}</AppText>
      {state.kind === 'downloading' && (
        <View style={styles.track}>
          <View style={[styles.bar, { width: `${state.progress * 100}%` }]} />
        </View>
      )}
      {state.kind === 'available' || state.kind === 'permission' ? (
        <PillButton label="Letöltés és telepítés" onPress={() => installRelease(state.release)} />
      ) : (
        <PillButton label="Frissítés keresése" kind="outline" disabled={busy} onPress={() => checkForUpdate()} />
      )}
      <View style={[styles.row, styles.divided]}>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">Automatikus keresés</AppText>
          <AppText variant="small" color="inkMuted">
            Magától szól egy ablakban, ha van új verzió.
          </AppText>
        </View>
        <Switch
          value={auto}
          onValueChange={setAutoUpdate}
          trackColor={{ true: Colors.blue, false: Colors.surfaceHigh }}
          thumbColor={Colors.ink}
          accessibilityLabel="Automatikus frissítéskeresés"
        />
      </View>
    </View>
  );
}

function SyncCard() {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!auth.configured) {
    return (
      <View style={styles.card}>
        <AppText variant="heading">Szinkronizálás</AppText>
        <AppText color="inkMuted">
          Még nincs beállítva. Amíg nincs, minden csak ezen az eszközön van, a telefon és a tablet nem látja egymást.
        </AppText>
      </View>
    );
  }

  if (auth.loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={Colors.ink} />
      </View>
    );
  }

  if (auth.session) {
    return (
      <View style={styles.card}>
        <AppText variant="heading">Szinkronizálás be</AppText>
        <AppText color="inkMuted">Bejelentkezve: {auth.session.user.email}</AppText>
        <SyncState />
        <AppText variant="small" color="inkMuted">
          A jegyzetek, a napok feladatai, a naptár, a sorozatok, a kategóriák és a tanulási idő megy át. A zárak eszközönként
          külön vannak. A jegyzetbe tett kép csak azon az eszközön látszik, ahol betetted.
        </AppText>
        <PillButton label="Szinkronizálás most" onPress={() => syncNow()} />
        <PillButton label="Kijelentkezés" kind="outline" onPress={() => auth.signOut()} />
      </View>
    );
  }

  const run = async (action: 'in' | 'up') => {
    setBusy(true);
    setMessage(null);
    const error = action === 'in' ? await auth.signIn(email.trim(), password) : await auth.signUp(email.trim(), password);
    setBusy(false);
    if (error) setMessage(error);
    else if (action === 'up') setMessage('Kész! Ha kérte, erősítsd meg az e-mail-címedet, aztán jelentkezz be.');
  };

  return (
    <View style={styles.card}>
      <AppText variant="heading">Szinkronizálás</AppText>
      <AppText color="inkMuted">
        Jelentkezz be ugyanazzal a fiókkal a telefonon és a tableten, és mindkettő ugyanazt látja. Ami eddig itt volt, megmarad, és
        összeolvad a másik eszközével.
      </AppText>
      <TextInput
        style={styles.input}
        placeholder="E-mail-cím"
        placeholderTextColor={Colors.inkMuted}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      <TextInput
        style={styles.input}
        placeholder="Jelszó"
        placeholderTextColor={Colors.inkMuted}
        secureTextEntry
        autoComplete="password"
        value={password}
        onChangeText={setPassword}
      />
      {message && <AppText variant="small">{message}</AppText>}
      <PillButton label="Bejelentkezés" disabled={busy || !email || !password} onPress={() => run('in')} />
      <PillButton label="Fiók létrehozása" kind="outline" disabled={busy || !email || !password} onPress={() => run('up')} />
    </View>
  );
}

function SyncState() {
  const sync = useSyncStatus();
  const at = sync.lastAt ? new Date(sync.lastAt).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }) : null;
  const text =
    sync.state === 'syncing'
      ? 'Szinkronizálás…'
      : sync.state === 'error'
        ? sync.error
        : at
          ? `Szinkronban, utoljára ${at}`
          : 'Indul…';
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: sync.state === 'error' ? Colors.danger : sync.state === 'ok' ? Colors.olive : Colors.blue }]} />
      <AppText variant="small" style={styles.flex}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  title: { flex: 1 },
  close: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  group: { gap: Spacing.sm },
  divided: { borderTopWidth: 1, borderTopColor: Colors.line, paddingTop: Spacing.md },
  label: { width: 52 },
  smallButton: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  track: { height: 8, borderRadius: 4, backgroundColor: Colors.surfaceHigh, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4, backgroundColor: Colors.blue },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.lg, gap: Spacing.md },
  input: {
    ...Type.body,
    color: Colors.ink,
    backgroundColor: Colors.bg,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    minHeight: 52,
  },
});
