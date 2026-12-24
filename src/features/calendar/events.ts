import { useSyncExternalStore } from 'react';

import { PALETTE, colorKey } from '@/features/notes/categories';
import { newId } from '@/features/notes/model';
import { addDays, dayKey, parseDayKey } from '@/lib/dates';
import { loadJson, saveJson } from '@/lib/kv';
import { onSyncedChange } from '@/lib/kv-events';

/**
 * A calendar event: one or more whole days (YYYY-MM-DD, `end` included), with
 * times unless it is all-day. Its colour is a palette key, so it shares the
 * category names the tasks use.
 */
export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  /** "HH:MM" on the start day; null when all-day. */
  startTime: string | null;
  /** "HH:MM" on the end day; null when all-day. */
  endTime: string | null;
  color: string;
  /** Muted on Napirend: drawn faint and left out of the "next up" countdown. */
  muted?: boolean;
  createdAt: number;
};

const KEY = 'events.v1';

let events: CalendarEvent[] = loadJson<CalendarEvent[]>(KEY) ?? [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

onSyncedChange<CalendarEvent[]>(KEY, (next) => {
  events = next;
  listeners.forEach((l) => l());
});

function commit(next: CalendarEvent[]) {
  events = next;
  saveJson(KEY, events);
  listeners.forEach((l) => l());
}

export function useEvents(): CalendarEvent[] {
  return useSyncExternalStore(subscribe, () => events, () => events);
}

/** The colour a new event starts with: the palette colour used least so far, so neighbours differ. */
export function nextEventColor(): string {
  const counts = new Map<string, number>(PALETTE.map((p) => [p.key, 0]));
  for (const e of events) {
    const key = colorKey(e.color);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: string = PALETTE[0].key;
  for (const p of PALETTE) if ((counts.get(p.key) ?? 0) < (counts.get(best) ?? 0)) best = p.key;
  return best;
}

export const EventsStore = {
  add(event: Omit<CalendarEvent, 'id' | 'createdAt'>): CalendarEvent {
    const created = { ...event, id: newId(), createdAt: Date.now() };
    commit([...events, created]);
    return created;
  },
  update(id: string, change: Partial<CalendarEvent>) {
    commit(events.map((e) => (e.id === id ? { ...e, ...change } : e)));
  },
  remove(id: string) {
    commit(events.filter((e) => e.id !== id));
  },
  /** Brings a just-deleted event back. */
  restore(event: CalendarEvent) {
    if (!events.some((e) => e.id === event.id)) commit([...events, event]);
  },
};

/** Events on `day`, all-day first, then by start time. */
export function eventsOn(all: CalendarEvent[], day: string): CalendarEvent[] {
  return all
    .filter((e) => e.start <= day && day <= e.end)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || startOn(a, day).localeCompare(startOn(b, day)) || a.createdAt - b.createdAt);
}

/** When it starts as seen from `day`: one that began earlier is already on at midnight. */
function startOn(e: CalendarEvent, day: string): string {
  return e.start < day ? '00:00' : (e.startTime ?? '');
}

/** One event's piece in one week row: columns [startCol, endCol] and its lane (line) in that week. */
export type WeekBar = { event: CalendarEvent; startCol: number; endCol: number; lane: number; continuesLeft: boolean; continuesRight: boolean };

/**
 * Lays the events out on one Monday-first week: each gets the first lane free
 * over all its days, longer and earlier ones first, so bars never overlap.
 */
export function weekBars(all: CalendarEvent[], weekStart: Date): WeekBar[] {
  const first = dayKey(weekStart);
  const last = dayKey(addDays(weekStart, 6));
  const inWeek = all
    .filter((e) => e.start <= last && e.end >= first)
    .sort((a, b) => a.start.localeCompare(b.start) || span(b) - span(a) || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.createdAt - b.createdAt);
  const lanes: boolean[][] = [];
  const out: WeekBar[] = [];
  for (const event of inWeek) {
    const startCol = event.start < first ? 0 : dayDiff(first, event.start);
    const endCol = event.end > last ? 6 : dayDiff(first, event.end);
    let lane = 0;
    while (lanes[lane]?.slice(startCol, endCol + 1).some(Boolean)) lane++;
    lanes[lane] ??= Array(7).fill(false);
    for (let c = startCol; c <= endCol; c++) lanes[lane][c] = true;
    out.push({ event, startCol, endCol, lane, continuesLeft: event.start < first, continuesRight: event.end > last });
  }
  return out;
}

function span(e: CalendarEvent): number {
  return dayDiff(e.start, e.end);
}

export function dayDiff(from: string, to: string): number {
  return Math.round((parseDayKey(to).getTime() - parseDayKey(from).getTime()) / 86_400_000);
}
