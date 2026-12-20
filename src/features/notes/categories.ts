import { useSyncExternalStore } from 'react';

import { loadJson, saveJson } from '@/lib/kv';
import { onSyncedChange } from '@/lib/kv-events';

/**
 * Task colours. Each can carry a category name she writes in ("Edzés", "Suli"),
 * so a colour on a task says what kind of thing it is. All are light enough for
 * the dark check mark (onAccent) on top.
 */
export const PALETTE = [
  { key: 'blue', color: '#8EA4BA' },
  { key: 'olive', color: '#9AA851' },
  { key: 'sand', color: '#C9A27A' },
  { key: 'orange', color: '#F0A05A' },
  { key: 'purple', color: '#B9A3E3' },
  { key: 'teal', color: '#6FC2B0' },
  { key: 'red', color: '#F0776A' },
  { key: 'yellow', color: '#E8CB5E' },
] as const;

export type ColorKey = (typeof PALETTE)[number]['key'];

/** Keys that were dropped from the palette, and the colour they show as now. */
const RENAMED: Record<string, string> = { pink: 'sand' };

/** The palette key a stored colour means today (old keys map to their replacement). */
export function colorKey<T extends string | null | undefined>(key: T): T | string {
  return key && RENAMED[key] ? RENAMED[key] : key;
}

export function colorOf(key: string | null | undefined): string | null {
  const current = colorKey(key);
  return PALETTE.find((p) => p.key === current)?.color ?? null;
}

const KEY = 'categories.v1';

/** Category name per colour key; a colour without a name is still usable. */
let names: Record<string, string> = migrateNames(loadJson<Record<string, string>>(KEY) ?? {});

/** A category name written on a renamed colour moves to its replacement. */
function migrateNames(stored: Record<string, string>): Record<string, string> {
  const out = { ...stored };
  for (const [from, to] of Object.entries(RENAMED)) {
    if (out[from] !== undefined && out[to] === undefined) out[to] = out[from];
    delete out[from];
  }
  return out;
}
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

onSyncedChange<Record<string, string>>(KEY, (next) => {
  names = migrateNames(next);
  listeners.forEach((l) => l());
});

export function useCategoryNames(): Record<string, string> {
  return useSyncExternalStore(subscribe, () => names, () => names);
}

export function setCategoryName(key: string, name: string) {
  names = { ...names, [key]: name };
  saveJson(KEY, names);
  listeners.forEach((l) => l());
}
