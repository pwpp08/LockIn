import { requireOptionalNativeModule } from 'expo';

export type LaunchableApp = { packageName: string; label: string };

type AppBlockerNative = {
  /** Usage Access: lets the blocker see which app is in front. */
  hasUsageAccess(): boolean;
  openUsageAccessSettings(): void;
  /** Do Not Disturb access, for the optional "Ne zavarjanak" while a lock holds. */
  hasDndAccess(): boolean;
  openDndAccessSettings(): void;
  /** "Display over other apps": lets the blocker cover a locked app. */
  canCoverApps(): boolean;
  openOverlaySettings(): void;
  /** Whether the background monitor that covers locked apps is running right now. */
  isMonitorRunning(): boolean;
  /** True when Android won't stop the blocker to save battery ("Korlátlan"). */
  isBatteryUnrestricted(): boolean;
  /** Shows the system dialog that lets the app run unrestricted in the background. */
  requestBatteryUnrestricted(): void;
  /** App info screen: battery use, and the ⋮ → "Allow restricted settings" switch, live here. */
  openAppDetails(): void;
  /** Apps with a launcher icon, sorted by name; our own app is left out. */
  getLaunchableApps(): LaunchableApp[];
  /** An app's launcher icon as a PNG data URI, `size` px square; null when the app isn't installed. */
  getAppIcon(packageName: string, size: number): string | null;
  /** Lock rules and settings, as JSON (see features/locks/sync.ts). */
  setConfig(json: string): void;
  /** { "YYYY-MM-DD": { total, done } } for the coming days. */
  setDayStatus(json: string): void;
  /** Today's open tasks for the blocked screen: { date, tasks: [{ text, importance }] }. */
  setTodayTasks(json: string): void;
  /** Minutes a "free minutes" rule's apps were used today, including a session still running. */
  getUsedMinutes(ruleId: string): number;
  /**
   * The running timer chain, '' when none: { segments: [{ name, kind, minutes }], index,
   * segmentStartedAt, pausedAt }. Shows the countdown notification and the lock-screen view.
   */
  setTimerState(json: string): void;
  /** True while the lock screen is up (the app may be showing over it). */
  isDeviceLocked(): boolean;
  /** Shows the PIN / fingerprint prompt to leave the lock screen. */
  requestUnlock(): void;
  /** Fires when the screen turns off. */
  addListener(event: 'onScreenOff', listener: () => void): { remove(): void };
  /** Download progress of an update, 0 … 1. */
  addListener(event: 'onUpdateProgress', listener: (e: { progress: number }) => void): { remove(): void };
  getAppVersion(): { name: string; code: number };
  /** Whether Android lets LockIn install APKs ("Install unknown apps"). */
  canInstallPackages(): boolean;
  openInstallPermissionSettings(): void;
  /** Downloads an APK to the app's cache; resolves with its path. */
  downloadUpdate(url: string): Promise<string>;
  /** Opens Android's installer for a downloaded APK. */
  installUpdate(path: string): void;
  /** What rings and vibrates when a segment ends: { study: { sound, vibrate }, break: { sound, vibrate } }. */
  setAlertSettings(json: string): void;
  /** Plays the end-of-segment alert for 'study' or 'break' now, to try it out. */
  testAlert(kind: 'study' | 'break'): void;
  /** Silences a ringing alert. */
  stopAlert(): void;
  /** Times (ms since epoch) of emergency unlocks in the last 30 days. */
  getEmergencyLog(): number[];
};

/** Null on web and in Expo Go: app blocking only exists in the Android build. */
export default requireOptionalNativeModule<AppBlockerNative>('AppBlocker');
