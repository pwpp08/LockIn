import AppBlocker from '@modules/app-blocker';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

import { segmentName, type Run } from '@/features/timer/model';

/**
 * Hands the running chain to Android, which keeps the countdown notification and
 * the view over the lock screen going while the app sleeps. Null clears both.
 */
export function syncTimerToSystem(run: Run | null) {
  if (!AppBlocker) return;
  if (!run) {
    AppBlocker.setTimerState('');
    return;
  }
  AppBlocker.setTimerState(
    JSON.stringify({
      segments: run.segments.map((s) => ({ name: segmentName(s), kind: s.kind, minutes: s.minutes })),
      index: run.index,
      segmentStartedAt: run.segmentStartedAt,
      pausedAt: run.pausedAt,
    }),
  );
}

/** Android 13+ asks once before an app may show notifications; the countdown needs it. */
export async function askForTimerNotifications() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await PermissionsAndroid.check(permission)) return;
  await PermissionsAndroid.request(permission).catch(() => {});
}

/** Whether the phone's lock screen is up (this view may be showing over it). Always false on the web. */
export function useDeviceLocked(): boolean {
  const [locked, setLocked] = useState(() => AppBlocker?.isDeviceLocked() ?? false);
  useEffect(() => {
    if (!AppBlocker) return;
    const blocker = AppBlocker;
    const check = () => setLocked(blocker.isDeviceLocked());
    const id = setInterval(check, 700);
    const sub = AppState.addEventListener('change', check);
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  return locked;
}

/** The PIN / fingerprint prompt; the timer stays behind it. */
export function requestUnlock() {
  AppBlocker?.requestUnlock();
}

/**
 * When the screen turns off during a chain, the full-screen timer is put in front,
 * so it's what shows over the lock screen when the phone wakes.
 */
export function useTimerOverLockScreen(running: boolean) {
  const pathname = usePathname();
  const state = useRef({ running, pathname });
  useEffect(() => {
    state.current = { running, pathname };
  }, [running, pathname]);

  useEffect(() => {
    if (!AppBlocker) return;
    const sub = AppBlocker.addListener('onScreenOff', () => {
      if (state.current.running && state.current.pathname !== '/fokusz') router.push('/fokusz');
    });
    return () => sub.remove();
  }, []);
}
