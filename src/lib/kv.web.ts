import { confirmAction } from '@/lib/confirm';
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

let warnedFull = false;

export function saveJson(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) kv?.removeItem(key);
    else kv?.setItem(key, JSON.stringify(value));
  } catch (error) {
    // The browser's storage is full (usually pictures). Without a word, later edits vanish.
    console.warn('Nem sikerült menteni', error);
    if (!warnedFull) {
      warnedFull = true;
      confirmAction('Megtelt a tárhely', 'A legutóbbi változás nem mentődött el. Törölj néhány képet a jegyzetekből.', 'Rendben', () => {
        warnedFull = false;
      });
    }
    return;
  }
  emitLocalWrite(key);
}
