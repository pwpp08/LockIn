import { useSyncExternalStore } from 'react';

import { addDays, dayKey, startOfDay } from '@/lib/dates';
import { loadJson, saveJson } from '@/lib/kv';
import { onSyncedChange } from '@/lib/kv-events';

/**
 * Study time per local calendar day, in milliseconds: `{ "2026-12-19": 5400000 }`.
 * Every timer run adds to it as it goes, so a new run never overwrites an old one.
 */
export type StudyLog = Record<string, number>;

const KEY = 'study.log.v1';
/** The other synced devices' logs (see features/sync); what is shown is the sum of all of them. */
const OTHERS_KEY = 'study.log.others.v1';

/** Only this device's study: the timer adds to it, and it is what sync sends. */
let own: StudyLog = loadJson<StudyLog>(KEY) ?? {};
let others: StudyLog[] = loadJson<StudyLog[]>(OTHERS_KEY) ?? [];
let log: StudyLog = sum(own, others);
const listeners = new Set<() => void>();

function sum(mine: StudyLog, rest: StudyLog[]): StudyLog {
  if (rest.length === 0) return mine;
  const out = { ...mine };
  for (const other of rest) for (const [day, ms] of Object.entries(other)) out[day] = (out[day] ?? 0) + ms;
  return out;
}

onSyncedChange<StudyLog[]>(OTHERS_KEY, (next) => {
  others = next;
  log = sum(own, others);
  listeners.forEach((l) => l());
});

function commit(next: StudyLog) {
  own = next;
  log = sum(own, others);
  saveJson(KEY, own);
  listeners.forEach((l) => l());
}

/** Splits [from, to) at local midnights and adds each piece to its own day. */
export function splitByDay(from: number, to: number): [string, number][] {
  const pieces: [string, number][] = [];
  let at = from;
  while (at < to) {
    const day = new Date(at);
    const nextMidnight = addDays(startOfDay(day), 1).getTime();
    const end = Math.min(to, nextMidnight);
    pieces.push([dayKey(day), end - at]);
    at = end;
  }
  return pieces;
}

/** `ms` of study that ended at `endedAt` (it is spread back over midnight if it crossed one). */
export function addStudy(endedAt: number, ms: number) {
  if (!(ms > 0)) return;
  const next = { ...own };
  for (const [key, piece] of splitByDay(endedAt - ms, endedAt)) next[key] = (next[key] ?? 0) + piece;
  commit(next);
}

export function getStudyLog(): StudyLog {
  return log;
}

export function useStudyLog(): StudyLog {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => log,
    () => log,
  );
}

export type StudyStats = {
  /** Oldest first, one entry per day (zero for days without study). */
  days: { key: string; date: Date; ms: number }[];
  totalMs: number;
  /** Average over the days of the range that are already over or today. */
  averageMs: number;
  /** Average over only the days she studied on. */
  averageStudyDayMs: number;
  studyDays: number;
  best: { key: string; ms: number } | null;
};

/** The `count` days ending today. */
export function statsFor(source: StudyLog, today: Date, count: number): StudyStats {
  const days = Array.from({ length: count }, (_, i) => {
    const date = addDays(startOfDay(today), i - count + 1);
    const key = dayKey(date);
    return { key, date, ms: source[key] ?? 0 };
  });
  const totalMs = days.reduce((sum, d) => sum + d.ms, 0);
  const studied = days.filter((d) => d.ms >= 60_000);
  const best = days.reduce<StudyStats['best']>((b, d) => (d.ms > 0 && (!b || d.ms > b.ms) ? { key: d.key, ms: d.ms } : b), null);
  return {
    days,
    totalMs,
    averageMs: totalMs / count,
    averageStudyDayMs: studied.length ? studied.reduce((s, d) => s + d.ms, 0) / studied.length : 0,
    studyDays: studied.length,
    best,
  };
}

/** Days in a row, ending today (or yesterday, if today has nothing yet), with at least a minute of study. */
export function streak(source: StudyLog, today: Date): number {
  let day = startOfDay(today);
  if ((source[dayKey(day)] ?? 0) < 60_000) day = addDays(day, -1);
  let count = 0;
  while ((source[dayKey(day)] ?? 0) >= 60_000) {
    count += 1;
    day = addDays(day, -1);
  }
  return count;
}

/** Every day with study, newest first. */
export function studyHistory(source: StudyLog): { key: string; ms: number }[] {
  return Object.entries(source)
    .filter(([, ms]) => ms >= 60_000)
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([key, ms]) => ({ key, ms }));
}

/** A day can't hold more than this much study. */
export const MAX_DAY_MS = 24 * 60 * 60_000;

/** The part of a day's total that came from the other synced devices (this device can't change it). */
export function othersOnDay(key: string): number {
  return (log[key] ?? 0) - (own[key] ?? 0);
}

/** Study typed in by hand (no timer): adds `ms` to the day `key` (on this device, so sync sends it). */
export function addStudyOnDay(key: string, ms: number) {
  if (!(ms > 0)) return;
  setStudyOnDay(key, (log[key] ?? 0) + ms);
}

/**
 * Sets a day's total (all devices) by hand, to fix a wrong number. Only this device's part
 * changes, so the total can't go below what the other devices logged. Zero clears this device's part.
 */
export function setStudyOnDay(key: string, ms: number) {
  const next = { ...own };
  const total = Math.min(MAX_DAY_MS, Math.max(0, Math.round(ms)));
  const mine = Math.max(0, total - othersOnDay(key));
  if (mine > 0) next[key] = mine;
  else delete next[key];
  commit(next);
}
