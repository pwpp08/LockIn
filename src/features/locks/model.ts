import type { DayStatus } from '@/features/notes/model';

export type LockMode = 'from_time' | 'free_minutes';

export type LockRule = {
  id: string;
  name: string;
  /** Android package names, e.g. com.instagram.android. */
  packages: string[];
  /** Display names captured when the apps were picked. */
  appNames: Record<string, string>;
  /** "Reggeltől zárva": locked from `startTime`. "X perc szabad": `freeMinutes` a day across the rule's apps. */
  mode: LockMode;
  startTime: string;
  freeMinutes: number;
  enabled: boolean;
};

export type LockSettings = {
  /** A day without tasks locks nothing, so a free day stays free. */
  noTasksNoLock: boolean;
  /** How long an emergency unlock keeps an app open. */
  emergencyMinutes: number;
  /** Turn on Do Not Disturb while a lock holds (silences every app, not only the locked ones). */
  dndWhileLocked: boolean;
};

export const DEFAULT_SETTINGS: LockSettings = { noTasksNoLock: true, emergencyMinutes: 10, dndWhileLocked: false };

export function newRule(id: string): LockRule {
  return { id, name: '', packages: [], appNames: {}, mode: 'from_time', startTime: '06:00', freeMinutes: 30, enabled: true };
}

/** Today's tasks keep the locks shut until every one of them is ticked. */
export function tasksHoldLocks(status: DayStatus, settings: LockSettings): boolean {
  if (status.total === 0) return !settings.noTasksNoLock;
  return status.done < status.total;
}

export function minutesOfDay(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** Whether the rule's apps are shut right now (ignoring a running emergency unlock). */
export function isRuleLocking(
  rule: LockRule,
  status: DayStatus,
  settings: LockSettings,
  now: Date,
  usedMinutes: number,
): boolean {
  if (!rule.enabled || rule.packages.length === 0 || !tasksHoldLocks(status, settings)) return false;
  if (rule.mode === 'from_time') return now.getHours() * 60 + now.getMinutes() >= minutesOfDay(rule.startTime);
  return usedMinutes >= rule.freeMinutes;
}

export function ruleAppsLabel(rule: LockRule): string {
  const names = rule.packages.map((p) => rule.appNames[p] ?? p);
  if (names.length === 0) return 'Nincs app kiválasztva';
  return names.length <= 3 ? names.join(', ') : `${names.slice(0, 2).join(', ')} és még ${names.length - 2}`;
}

export function ruleModeLabel(rule: LockRule): string {
  return rule.mode === 'from_time'
    ? `${rule.startTime.replace(/^0/, '')}-tól zárva, amíg kész a mai lista`
    : `Napi ${rule.freeMinutes} perc szabad, utána zárva`;
}
