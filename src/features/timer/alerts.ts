import AppBlocker from '@modules/app-blocker';
import { useSyncExternalStore } from 'react';

import { loadJson, saveJson } from '@/lib/kv';

import type { SegmentKind } from './model';

export type AlertSound = 'none' | 'chime' | 'alarm';
export type AlertVibration = 'off' | 'short' | 'long';
export type AlertChoice = { sound: AlertSound; vibrate: AlertVibration };
/** Per kind of segment: what happens when that segment's time is up. */
export type AlertSettings = Record<SegmentKind, AlertChoice>;

export const SOUND_LABEL: Record<AlertSound, string> = { none: 'Nincs', chime: 'Csengés', alarm: 'Ébresztő' };
export const VIBRATION_LABEL: Record<AlertVibration, string> = { off: 'Ki', short: 'Rövid', long: 'Hosszú' };

const KEY = 'timer.alerts';
const DEFAULTS: AlertSettings = {
  study: { sound: 'chime', vibrate: 'long' },
  break: { sound: 'chime', vibrate: 'long' },
};

let settings: AlertSettings = { ...DEFAULTS, ...loadJson<AlertSettings>(KEY) };
const listeners = new Set<() => void>();

// Android plays the alerts itself (the app may be asleep then), so it keeps its own copy.
AppBlocker?.setAlertSettings(JSON.stringify(settings));

export function useAlertSettings(): AlertSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => settings,
    () => settings,
  );
}

export function setAlert(kind: SegmentKind, change: Partial<AlertChoice>) {
  settings = { ...settings, [kind]: { ...settings[kind], ...change } };
  saveJson(KEY, settings);
  AppBlocker?.setAlertSettings(JSON.stringify(settings));
  listeners.forEach((l) => l());
}

export function testAlert(kind: SegmentKind) {
  AppBlocker?.testAlert(kind);
}

/** Opening the app answers a ringing alert. */
export function stopAlert() {
  AppBlocker?.stopAlert();
}
