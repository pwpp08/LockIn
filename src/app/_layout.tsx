import {
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { ConfirmHost } from '@/components/confirm-host';
import { Colors } from '@/constants/theme';
import { useLockSync } from '@/features/locks/sync';
import { startSync, stopSync } from '@/features/sync/engine';
import { useReminderSync } from '@/features/notes/reminders';
import { stopAlert } from '@/features/timer/alerts';
import { useTimerOverLockScreen } from '@/features/timer/lock-screen';
import { TimerProvider, useTimer } from '@/features/timer/timer-store';
import { UpdatePrompt } from '@/features/update/update-prompt';
import { autoCheck } from '@/features/update/updater';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useBackIsDone } from '@/lib/back-is-done';
import { useOrientationPolicy } from '@/lib/layout';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_700Bold,
    BricolageGrotesque_800ExtraBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const ready = fontsLoaded || fontError != null;
  useOrientationPolicy();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
      <AuthProvider>
        <TimerProvider>
          <CloudSync />
          <LockSync />
          <ReminderSync />
          <BackIsDone />
          <UpdateCheck />
          <TimerOverLockScreen />
          <UpdatePrompt />
          <ConfirmHost />
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: Colors.bg },
            }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="jegyzet/[id]" />
            <Stack.Screen name="zar/[id]" />
            <Stack.Screen name="naptar" />
            <Stack.Screen name="nap/[day]" />
            <Stack.Screen name="statisztika" />
            <Stack.Screen name="beallitasok" options={{ presentation: 'modal' }} />
            <Stack.Screen name="fokusz" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
          </Stack>
        </TimerProvider>
      </AuthProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

/** While a chain runs, the full-screen timer is what waits over the lock screen. */
function TimerOverLockScreen() {
  const timer = useTimer();
  useTimerOverLockScreen(timer.run !== null);
  // Opening the app (over the lock screen too) silences a ringing end-of-segment alert.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && stopAlert());
    return () => sub.remove();
  }, []);
  return null;
}

/** Looks for a new version on launch and whenever the app comes back; UpdatePrompt shows what it finds. */
function UpdateCheck() {
  useEffect(() => {
    const id = setTimeout(autoCheck, 3000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && autoCheck());
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, []);
  return null;
}

/** Phone ↔ tablet sync runs while signed in (Beállítások → Szinkronizálás). */
function CloudSync() {
  const userId = useAuth().session?.user.id ?? null;
  useEffect(() => {
    if (userId) startSync(userId);
    else stopSync();
  }, [userId]);
  return null;
}

/** Pushes today's tasks and the lock rules to the phone's blocker (no-op on web). */
function LockSync() {
  useLockSync();
  return null;
}

/** Schedules the notifications of tasks planned with a reminder. */
function ReminderSync() {
  useReminderSync();
  return null;
}

/** Back while typing closes the keyboard, like "Kész". */
function BackIsDone() {
  useBackIsDone();
  return null;
}
