import { requireOptionalNativeModule } from 'expo';

export type LaunchableApp = { packageName: string; label: string };

type AppBlockerNative = {
  isServiceEnabled(): boolean;
  /** Whether the notification listener that hides locked apps' notifications is allowed. */
  isNotificationAccessEnabled(): boolean;
  openNotificationAccessSettings(): void;
  /** True when Android won't stop the blocker to save battery ("Korlátlan"). */
  isBatteryUnrestricted(): boolean;
  /** Shows the system dialog that lets the app run unrestricted in the background. */
  requestBatteryUnrestricted(): void;
  openAccessibilitySettings(): void;
  /** App info screen: "Allow restricted settings" (⋮) and battery use live here. */
  openAppDetails(): void;
  /** Apps with a launcher icon, sorted by name; our own app is left out. */
  getLaunchableApps(): LaunchableApp[];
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
  /** Times (ms since epoch) of emergency unlocks in the last 30 days. */
  getEmergencyLog(): number[];
};

/** Null on web and in Expo Go: app blocking only exists in the Android build. */
export default requireOptionalNativeModule<AppBlockerNative>('AppBlocker');
