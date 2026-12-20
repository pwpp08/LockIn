import { emitLocalWrite } from '@/lib/kv-events';

export const kv: Storage | undefined = typeof window === 'undefined' ? undefined : window.localStorage;

export function loadJson<T>(key: string): T | null {
  try {
    const raw = kv?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveJson(key: string, value: unknown): void {
  if (value === null || value === undefined) kv?.removeItem(key);
  else kv?.setItem(key, JSON.stringify(value));
  emitLocalWrite(key);
}
