import type { RealtimeChannel } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { newId } from '@/features/notes/model';
import { kv, loadJson, saveJson } from '@/lib/kv';
import { emitSyncedChange, flushPendingWrites, onLocalWrite } from '@/lib/kv-events';
import { supabase } from '@/lib/supabase';

import { SYNCED, type ItemStore, type PerDeviceStore, type SyncedStore } from './docs';
import { baseOf, emptyBase, emptyDoc, localDoc, mergeDocs, sameJson, toList, type Base, type ItemDoc } from './merge';

/**
 * Phone ↔ tablet sync. Everything is saved on the device first, as before; once
 * signed in, each synced store is also one row in Supabase (`kv_docs`). A sync
 * pulls the row, merges it with what is on the device item by item, saves the
 * result on the device and pushes it back. It runs a moment after a change, when
 * the app comes to the front, once a minute while open, and as soon as the other
 * device pushes (Supabase Realtime).
 */

const TABLE = 'kv_docs';
const DEVICE_KEY = 'sync.device';
const CHANGE_DELAY = 1500;
const EVERY = 60_000;

export type SyncStatus = {
  state: 'off' | 'syncing' | 'ok' | 'error';
  lastAt: number | null;
  error: string | null;
};

let status: SyncStatus = { state: 'off', lastAt: null, error: null };
const statusListeners = new Set<() => void>();

function setStatus(change: Partial<SyncStatus>) {
  status = { ...status, ...change };
  statusListeners.forEach((l) => l());
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => statusListeners.delete(l);
    },
    () => status,
    () => status,
  );
}

function deviceId(): string {
  let id = loadJson<string>(DEVICE_KEY);
  if (!id) {
    id = newId();
    saveJson(DEVICE_KEY, id);
  }
  return id;
}

/** Writes a merged value on the device without counting it as a local change, and tells its store. */
function writeFromSync(key: string, value: unknown) {
  kv?.setItem(key, JSON.stringify(value));
  emitSyncedChange(key, value);
}

type Row = { value: unknown; updated_at: string };

async function pull(key: string): Promise<Row | null> {
  const { data, error } = await supabase!.from(TABLE).select('value, updated_at').eq('key', key).maybeSingle();
  if (error) throw error;
  return data as Row | null;
}

/** Saves `value` only if the row is still the one pulled; false means the other device got there first. */
async function push(key: string, value: unknown, pulled: Row | null): Promise<boolean> {
  if (!pulled) {
    const { error } = await supabase!.from(TABLE).insert({ key, value });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  const { data, error } = await supabase!.from(TABLE).update({ value }).eq('key', key).eq('updated_at', pulled.updated_at).select('key');
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

async function syncItems<T>(store: ItemStore<T>, userId: string) {
  const baseKey = `sync.base.${userId}.${store.key}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await pull(store.key);
    const remote = (row?.value as ItemDoc<T> | undefined) ?? emptyDoc<T>();

    // From here to the device write nothing waits, so no edit can slip in between.
    flushPendingWrites();
    const base = loadJson<Base>(baseKey) ?? emptyBase();
    const stored = loadJson<unknown>(store.key);
    const now = Date.now();
    const mine = localDoc(store.decode(stored), store.rules, base, now);
    const merged = mergeDocs(mine, remote, base, store.rules, now);
    const encoded = store.encode(toList(merged, store.rules));
    if (!sameJson(encoded, stored ?? store.encode([]))) writeFromSync(store.key, encoded);
    // The device now holds what was pulled. Remember that already: if the push below fails,
    // those items must not look like new ones made here, or a delete made meanwhile comes back.
    if (row) saveJson(baseKey, baseOf(remote, store.rules));

    if (row && sameJson(merged, remote)) {
      saveJson(baseKey, baseOf(merged, store.rules));
      return;
    }
    if (await push(store.key, merged, row)) {
      saveJson(baseKey, baseOf(merged, store.rules));
      return;
    }
  }
  throw new Error('A másik eszköz épp most is ment; mindjárt újra próbálom.');
}

type DeviceDoc = { devices: Record<string, unknown> };

async function syncPerDevice(store: PerDeviceStore) {
  const me = deviceId();
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await pull(store.key);
    const devices = (row?.value as DeviceDoc | undefined)?.devices ?? {};
    const own = loadJson<unknown>(store.key) ?? {};
    const others = Object.entries(devices).filter(([id]) => id !== me).map(([, value]) => value);
    if (!sameJson(others, loadJson(store.othersKey) ?? [])) writeFromSync(store.othersKey, others);
    if (row && sameJson(devices[me], own)) return;
    if (await push(store.key, { devices: { ...devices, [me]: own } }, row)) return;
  }
  throw new Error('A másik eszköz épp most is ment; mindjárt újra próbálom.');
}

// ---- Scheduling: one sync at a time, everything else waits in line.

let userId: string | null = null;
let running: Promise<void> = Promise.resolve();
const queued = new Set<string>();
let changeTimer: ReturnType<typeof setTimeout> | null = null;
const pendingChanges = new Set<string>();

function storeFor(key: string): SyncedStore | undefined {
  return SYNCED.find((s) => s.key === key);
}

function enqueue(keys: string[]) {
  if (!userId || !supabase) return Promise.resolve();
  const fresh = keys.filter((k) => !queued.has(k));
  if (fresh.length === 0) return running;
  fresh.forEach((k) => queued.add(k));
  const user = userId;
  running = running.then(async () => {
    if (userId !== user) return;
    setStatus({ state: 'syncing' });
    try {
      for (const key of fresh) {
        queued.delete(key);
        const store = storeFor(key);
        if (!store) continue;
        if (store.kind === 'items') await syncItems(store, user);
        else await syncPerDevice(store);
      }
      setStatus({ state: 'ok', lastAt: Date.now(), error: null });
    } catch (error) {
      fresh.forEach((k) => queued.delete(k));
      setStatus({ state: 'error', error: describe(error) });
    }
  });
  return running;
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error);
  if (/fetch|network/i.test(message)) return 'Nincs internet. Ami itt változik, megmarad, és később átmegy.';
  if (/kv_docs/i.test(message) && /exist|schema cache/i.test(message)) return 'A Supabase-ben még nincs kv_docs tábla (futtasd le a 0002_kv_docs.sql-t).';
  return message;
}

/** Syncs every store now. */
export function syncNow(): Promise<void> {
  return enqueue(SYNCED.map((s) => s.key));
}

// ---- Starting and stopping with the sign-in.

let stopFns: (() => void)[] = [];

export function startSync(user: string) {
  if (userId === user) return;
  stopSync();
  userId = user;
  setStatus({ state: 'syncing', error: null });

  stopFns.push(
    onLocalWrite((key) => {
      if (!storeFor(key)) return;
      pendingChanges.add(key);
      if (changeTimer) clearTimeout(changeTimer);
      changeTimer = setTimeout(() => {
        changeTimer = null;
        const keys = [...pendingChanges];
        pendingChanges.clear();
        enqueue(keys);
      }, CHANGE_DELAY);
    }),
  );

  const app = AppState.addEventListener('change', (state) => state === 'active' && syncNow());
  stopFns.push(() => app.remove());

  const interval = setInterval(() => AppState.currentState === 'active' && syncNow(), EVERY);
  stopFns.push(() => clearInterval(interval));

  const channel: RealtimeChannel = supabase!
    .channel(`kv_docs:${user}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: TABLE, filter: `user_id=eq.${user}` }, (payload) => {
      const key = (payload.new as { key?: string } | null)?.key;
      if (key) enqueue([key]);
    })
    .subscribe();
  stopFns.push(() => void supabase!.removeChannel(channel));

  syncNow();
}

export function stopSync() {
  stopFns.forEach((stop) => stop());
  stopFns = [];
  if (changeTimer) clearTimeout(changeTimer);
  changeTimer = null;
  pendingChanges.clear();
  queued.clear();
  userId = null;
  setStatus({ state: 'off', error: null });
}
