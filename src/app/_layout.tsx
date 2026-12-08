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
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { ConfirmHost } from '@/components/confirm-host';
import { Colors } from '@/constants/theme';
import { useLockSync } from '@/features/locks/sync';
import { useTimerOverLockScreen } from '@/features/timer/lock-screen';
import { TimerProvider, useTimer } from '@/features/timer/timer-store';
import { AuthProvider } from '@/lib/auth';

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
  return null;
}

/** Pushes today's tasks and the lock rules to the phone's blocker (no-op on web). */
function LockSync() {
  useLockSync();
  return null;
}
