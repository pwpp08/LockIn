import { useSyncExternalStore } from 'react';

import { loadJson, saveJson } from '@/lib/kv';

/**
 * Task colours. Each can carry a category name she writes in ("Edzés", "Suli"),
 * so a colour on a task says what kind of thing it is. All are light enough for
 * the dark check mark (onAccent) on top.
 */
export const PALETTE = [
  { key: 'blue', color: '#8EA4BA' },
  { key: 'olive', color: '#9AA851' },
  { key: 'pink', color: '#FF8FCF' },
  { key: 'orange', color: '#F0A05A' },
  { key: 'purple', color: '#B9A3E3' },
  { key: 'teal', color: '#6FC2B0' },
  { key: 'red', color: '#F0776A' },
  { key: 'yellow', color: '#E8CB5E' },
] as const;

export type ColorKey = (typeof PALETTE)[number]['key'];

export function colorOf(key: string | null | undefined): string | null {
  return PALETTE.find((p) => p.key === key)?.color ?? null;
}

const KEY = 'categories.v1';

/** Category name per colour key; a colour without a name is still usable. */
let names: Record<string, string> = loadJson<Record<string, string>>(KEY) ?? {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCategoryNames(): Record<string, string> {
  return useSyncExternalStore(subscribe, () => names, () => names);
}

export function setCategoryName(key: string, name: string) {
  names = { ...names, [key]: name };
  saveJson(KEY, names);
  listeners.forEach((l) => l());
}
