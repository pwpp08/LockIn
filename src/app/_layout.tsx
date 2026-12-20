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
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { ConfirmHost } from '@/components/confirm-host';
import { Colors } from '@/constants/theme';
import { useLockSync } from '@/features/locks/sync';
import { stopAlert } from '@/features/timer/alerts';
import { useTimerOverLockScreen } from '@/features/timer/lock-screen';
import { TimerProvider, useTimer } from '@/features/timer/timer-store';
import { autoCheck, installRelease } from '@/features/update/updater';
import { AuthProvider } from '@/lib/auth';
import { confirmAction } from '@/lib/confirm';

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

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
      <AuthProvider>
        <TimerProvider>
          <LockSync />
          <UpdateCheck />
          <TimerOverLockScreen />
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

/** A new version on GitHub: offer it once on launch (Beállítások has the details). */
function UpdateCheck() {
  useEffect(() => {
    const id = setTimeout(async () => {
      const release = await autoCheck();
      if (!release) return;
      confirmAction(
        `Új verzió: ${release.version}`,
        'Elérhető a LockIn új verziója. Letöltöd és telepíted most? Az adataid megmaradnak.',
        'Frissítés',
        () => {
          router.push('/beallitasok');
          installRelease(release);
        },
      );
    }, 3000);
    return () => clearTimeout(id);
  }, []);
  return null;
}

/** Pushes today's tasks and the lock rules to the phone's blocker (no-op on web). */
function LockSync() {
  useLockSync();
  return null;
}
