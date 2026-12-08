import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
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
      <SyncCard />
    </Screen>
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
          Még nincs beállítva. Amíg nincs, minden csak ezen az eszközön van.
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
      <AppText color="inkMuted">Jelentkezz be, hogy a telefon és a gép ugyanazt lássa.</AppText>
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

const styles = StyleSheet.create({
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
