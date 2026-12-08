import { useSyncExternalStore } from 'react';

import { newId } from '@/features/notes/model';
import { loadJson, saveJson } from '@/lib/kv';

import { DEFAULT_SETTINGS, newRule, type LockRule, type LockSettings } from './model';

const KEY = 'locks.v1';

type LocksState = { rules: LockRule[]; settings: LockSettings };

const saved = loadJson<Partial<LocksState>>(KEY);
let state: LocksState = {
  rules: saved?.rules ?? [],
  settings: { ...DEFAULT_SETTINGS, ...saved?.settings },
};
const listeners = new Set<() => void>();

function commit(next: LocksState) {
  state = next;
  saveJson(KEY, state);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocks(): LocksState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export const LocksStore = {
  /** Not saved until the editor saves it. */
  draft(): LockRule {
    return newRule(newId());
  },

  save(rule: LockRule) {
    const exists = state.rules.some((r) => r.id === rule.id);
    commit({ ...state, rules: exists ? state.rules.map((r) => (r.id === rule.id ? rule : r)) : [...state.rules, rule] });
  },

  remove(id: string) {
    commit({ ...state, rules: state.rules.filter((r) => r.id !== id) });
  },

  setEnabled(id: string, enabled: boolean) {
    commit({ ...state, rules: state.rules.map((r) => (r.id === id ? { ...r, enabled } : r)) });
  },

  setSettings(change: Partial<LockSettings>) {
    commit({ ...state, settings: { ...state.settings, ...change } });
  },
};
