/**
 * Hooks between the local stores and cloud sync, kept apart from kv.ts so the
 * native and web storage files share them.
 */

type Listener<T> = (value: T) => void;

const localWrites = new Set<Listener<string>>();
const syncedChanges = new Map<string, Set<Listener<unknown>>>();
const flushers = new Set<() => void>();

/** Called by saveJson: the app itself changed `key`. */
export function emitLocalWrite(key: string) {
  localWrites.forEach((listener) => listener(key));
}

export function onLocalWrite(listener: Listener<string>): () => void {
  localWrites.add(listener);
  return () => localWrites.delete(listener);
}

/** Sync wrote a merged value for `key` (from the other device); the store showing it reloads. */
export function emitSyncedChange(key: string, value: unknown) {
  syncedChanges.get(key)?.forEach((listener) => listener(value));
}

export function onSyncedChange<T>(key: string, listener: Listener<T>): () => void {
  let set = syncedChanges.get(key);
  if (!set) syncedChanges.set(key, (set = new Set()));
  set.add(listener as Listener<unknown>);
  return () => set.delete(listener as Listener<unknown>);
}

/** A store that batches its writes registers here, so sync reads what is on screen. */
export function onFlushRequest(flush: () => void): () => void {
  flushers.add(flush);
  return () => flushers.delete(flush);
}

export function flushPendingWrites() {
  flushers.forEach((flush) => flush());
}
