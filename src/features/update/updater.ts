import AppBlocker from '@modules/app-blocker';
import { useSyncExternalStore } from 'react';

import { loadJson, saveJson } from '@/lib/kv';

/** New versions are published as GitHub releases, with the APK attached. */
const RELEASES_URL = 'https://api.github.com/repos/pwpp08/LockIn/releases/latest';
const AUTO_KEY = 'update.auto';
const LAST_CHECK_KEY = 'update.lastCheck';
const DISMISSED_KEY = 'update.dismissed';
/** How often the app looks on its own (on launch and whenever it comes back to the front). */
const AUTO_EVERY_MS = 30 * 60 * 1000;
/** After "Később", the same version is offered again this much later. */
const SNOOZE_MS = 12 * 60 * 60 * 1000;

export type Release = { version: string; url: string; notes: string };

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest' }
  | { kind: 'available'; release: Release }
  | { kind: 'downloading'; release: Release; progress: number }
  | { kind: 'permission'; release: Release }
  | { kind: 'installing'; release: Release }
  | { kind: 'error'; message: string };

let state: UpdateState = { kind: 'idle' };
let auto = loadJson<boolean>(AUTO_KEY) ?? true;
/** A new version found by the automatic check, waiting in the popup. */
let offer: Release | null = null;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useUpdateState(): UpdateState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function useAutoUpdate(): boolean {
  return useSyncExternalStore(subscribe, () => auto, () => auto);
}

export function useUpdateOffer(): Release | null {
  return useSyncExternalStore(subscribe, () => offer, () => offer);
}

function setOffer(next: Release | null) {
  offer = next;
  listeners.forEach((l) => l());
}

/** "Később": hide the popup and don't offer this version again for a while. */
export function snoozeOffer() {
  if (offer) saveJson(DISMISSED_KEY, { version: offer.version, at: Date.now() });
  setOffer(null);
}

/** "Frissítés": hide the popup and start the install. */
export function acceptOffer() {
  const release = offer;
  setOffer(null);
  if (release) installRelease(release);
}

export function setAutoUpdate(on: boolean) {
  auto = on;
  saveJson(AUTO_KEY, on);
  listeners.forEach((l) => l());
}

/** Only the Android build can update itself. */
export const canSelfUpdate = AppBlocker !== null;

export function currentVersion(): string {
  return AppBlocker?.getAppVersion().name ?? '–';
}

/** "1.10.0" > "1.9.2": compares number by number. */
export function isNewer(candidate: string, current: string): boolean {
  const a = candidate.replace(/^v/, '').split('.').map(Number);
  const b = current.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function checkForUpdate(): Promise<Release | null> {
  if (!AppBlocker) return null;
  set({ kind: 'checking' });
  try {
    const res = await fetch(RELEASES_URL, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) {
      set({ kind: 'latest' });
      return null;
    }
    if (!res.ok) throw new Error(`GitHub: ${res.status}`);
    const data = (await res.json()) as { tag_name: string; body?: string; assets: { name: string; browser_download_url: string }[] };
    saveJson(LAST_CHECK_KEY, Date.now());
    const apk = data.assets.find((a) => a.name.endsWith('.apk'));
    const version = data.tag_name.replace(/^v/, '');
    if (!apk || !isNewer(version, currentVersion())) {
      set({ kind: 'latest' });
      return null;
    }
    const release = { version, url: apk.browser_download_url, notes: data.body ?? '' };
    set({ kind: 'available', release });
    return release;
  } catch (e) {
    set({ kind: 'error', message: e instanceof Error ? e.message : 'Nem sikerült elérni a GitHubot.' });
    return null;
  }
}

/** Downloads the release's APK and opens Android's installer (asking for the permission first if needed). */
export async function installRelease(release: Release) {
  const blocker = AppBlocker;
  if (!blocker) return;
  if (!blocker.canInstallPackages()) {
    set({ kind: 'permission', release });
    blocker.openInstallPermissionSettings();
    return;
  }
  set({ kind: 'downloading', release, progress: 0 });
  const sub = blocker.addListener('onUpdateProgress', ({ progress }) => set({ kind: 'downloading', release, progress }));
  try {
    const path = await blocker.downloadUpdate(release.url);
    set({ kind: 'installing', release });
    blocker.installUpdate(path);
  } catch (e) {
    set({ kind: 'error', message: e instanceof Error ? e.message : 'A letöltés nem sikerült.' });
  } finally {
    sub.remove();
  }
}

/**
 * On launch and on every return to the app: a quiet look for a new version (at most every
 * half hour). If there is one, it's put up as a popup, unless it was just snoozed.
 */
export async function autoCheck(): Promise<Release | null> {
  if (!AppBlocker || !auto || offer) return null;
  // Mid-update (downloading, waiting for the install permission or the installer): leave it be.
  if (state.kind === 'checking' || state.kind === 'downloading' || state.kind === 'permission' || state.kind === 'installing') return null;
  const last = loadJson<number>(LAST_CHECK_KEY) ?? 0;
  if (Date.now() - last < AUTO_EVERY_MS) return null;
  const release = await checkForUpdate();
  if (!release) return null;
  const dismissed = loadJson<{ version: string; at: number }>(DISMISSED_KEY);
  if (dismissed?.version === release.version && Date.now() - dismissed.at < SNOOZE_MS) return null;
  setOffer(release);
  return release;
}
