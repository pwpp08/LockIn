/**
 * Merging one store's items between devices, without a server-side clock.
 *
 * Each device remembers what every item looked like at its last sync (a hash, the
 * "base"). An item whose hash differs from the base was changed here since then
 * and gets the current time; the newer change of an item wins. An item that was
 * in the base and is gone was deleted here, and is remembered as a tombstone so
 * the other device deletes it too instead of sending it back.
 */

export type Entry<T> = { v: T; t: number };

/** What is stored in the cloud for one store. */
export type ItemDoc<T> = {
  items: Record<string, Entry<T>>;
  /** Deleted ids and when. */
  dead: Record<string, number>;
  /** The list's order (notes and chains are in her own order). */
  order: { ids: string[]; t: number };
};

type Stamp = { h: string; t: number };

/** What this device saw at its last sync. `sub` holds the hash of each part (a note's lines). */
export type Base = {
  items: Record<string, Stamp & { sub?: Record<string, string> }>;
  dead: Record<string, number>;
  order: Stamp;
};

export type ItemRules<T> = {
  idOf(item: T): string;
  /** Parts that can be merged one by one when both devices changed the same item. */
  parts?(item: T): { id: string; value: unknown }[];
  /** Combines an item both devices changed since the base, part by part. */
  mergeBoth?(local: T, remote: T, baseParts: Record<string, string> | undefined): T;
  /** Fixes up the merged result (e.g. two pages made for the same day become one). */
  normalize?(doc: ItemDoc<T>): void;
  /** Items without a place in the order go first (notes) or last (chains). */
  newFirst?: boolean;
};

/** Tombstones are forgotten after this long. */
const DEAD_TTL = 365 * 86_400_000;

/** FNV-1a, 32 bit, plus the length: only used to notice changes. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}.${text.length.toString(36)}`;
}

export const hashOf = (value: unknown) => hash(canonical(value) ?? '');

export function emptyBase(): Base {
  return { items: {}, dead: {}, order: { h: hash(''), t: 0 } };
}

export function emptyDoc<T>(): ItemDoc<T> {
  return { items: {}, dead: {}, order: { ids: [], t: 0 } };
}

/** This device's list as a document, stamped against the base. */
export function localDoc<T>(list: T[], rules: ItemRules<T>, base: Base, now: number): ItemDoc<T> {
  const items: Record<string, Entry<T>> = {};
  for (const item of list) {
    const id = rules.idOf(item);
    const seen = base.items[id];
    // A change is always later than the version it was made on, also with a slow clock.
    items[id] = { v: item, t: seen && seen.h === hashOf(item) ? seen.t : Math.max(now, (seen?.t ?? 0) + 1) };
  }
  const dead = { ...base.dead };
  for (const [id, seen] of Object.entries(base.items)) if (!(id in items)) dead[id] = Math.max(now, seen.t + 1);
  const ids = Object.keys(items).length === list.length ? list.map(rules.idOf) : [...new Set(list.map(rules.idOf))];
  const orderHash = hash(ids.join(','));
  return { items, dead, order: { ids, t: base.order.h === orderHash ? base.order.t : Math.max(now, base.order.t + 1) } };
}

export function mergeDocs<T>(local: ItemDoc<T>, remote: ItemDoc<T>, base: Base, rules: ItemRules<T>, now: number): ItemDoc<T> {
  const dead: Record<string, number> = { ...remote.dead };
  for (const [id, t] of Object.entries(local.dead)) dead[id] = Math.max(dead[id] ?? 0, t);

  // A device that has never synced: its defaults must not overwrite what is already saved.
  const first = base.order.t === 0 && Object.keys(base.items).length === 0 && Object.keys(remote.items).length > 0;

  const items: Record<string, Entry<T>> = {};
  for (const id of new Set([...Object.keys(local.items), ...Object.keys(remote.items)])) {
    const a = local.items[id];
    const b = remote.items[id];
    let pick: Entry<T>;
    if (!a || !b) pick = a ?? b;
    else if (hashOf(a.v) === hashOf(b.v)) pick = { v: a.v, t: Math.max(a.t, b.t) };
    else if (first && !rules.mergeBoth) pick = b;
    else {
      const since = base.items[id]?.t ?? 0;
      if (rules.mergeBoth && a.t > since && b.t > since) {
        pick = { v: rules.mergeBoth(a.v, b.v, base.items[id]?.sub), t: Math.max(a.t, b.t) };
      } else if (a.t !== b.t) pick = a.t > b.t ? a : b;
      // Same moment on both: any fixed rule works, as long as both devices pick the same.
      else pick = hashOf(a.v) > hashOf(b.v) ? a : b;
    }
    if (dead[id] !== undefined && dead[id] >= pick.t) continue;
    delete dead[id];
    items[id] = pick;
  }
  for (const [id, t] of Object.entries(dead)) if (now - t > DEAD_TTL) delete dead[id];

  // On a tie the saved order wins, so both devices settle on the same one.
  const order = !first && local.order.t > remote.order.t ? local.order : remote.order;
  const doc: ItemDoc<T> = { items, dead, order: { ids: order.ids.filter((id) => id in items), t: order.t } };
  rules.normalize?.(doc);
  // Spell out where the unplaced items go, or two devices keep disagreeing and push for ever.
  doc.order.ids = toList(doc, rules).map(rules.idOf);
  return doc;
}

/** The document as the list the store keeps. */
export function toList<T>(doc: ItemDoc<T>, rules: ItemRules<T>): T[] {
  const placed = new Set(doc.order.ids);
  const unplaced = Object.entries(doc.items)
    .filter(([id]) => !placed.has(id))
    .sort(([, a], [, b]) => (rules.newFirst ? b.t - a.t : a.t - b.t))
    .map(([id]) => id);
  const ids = rules.newFirst ? [...unplaced, ...doc.order.ids] : [...doc.order.ids, ...unplaced];
  return ids.filter((id) => id in doc.items).map((id) => doc.items[id].v);
}

/** What to remember as the base after a sync that ended with `doc`. */
export function baseOf<T>(doc: ItemDoc<T>, rules: ItemRules<T>): Base {
  const items: Base['items'] = {};
  for (const [id, entry] of Object.entries(doc.items)) {
    items[id] = { h: hashOf(entry.v), t: entry.t };
    if (rules.parts) items[id].sub = Object.fromEntries(rules.parts(entry.v).map((p) => [p.id, hashOf(p.value)]));
  }
  const list = toList(doc, rules).map(rules.idOf);
  return { items, dead: { ...doc.dead }, order: { h: hash(list.join(',')), t: doc.order.t } };
}

/** JSON with object keys sorted: the database hands documents back with its own key order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

export function sameJson(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

/**
 * Three-way merge of two versions of a list of parts (a note's lines) that both
 * changed since the base: a part changed on one side keeps that change, a part
 * deleted on one side and untouched on the other goes, new parts from both stay.
 * The order is the local one, with the other side's new parts placed after the
 * part they follow there.
 */
export function mergeParts<P>(local: P[], remote: P[], idOf: (p: P) => string, base: Record<string, string> | undefined): P[] {
  const baseHash = base ?? {};
  const localById = new Map(local.map((p) => [idOf(p), p]));
  const remoteById = new Map(remote.map((p) => [idOf(p), p]));
  const changed = (p: P | undefined, id: string) => p !== undefined && hashOf(p) !== baseHash[id];

  const keep = (id: string): P | undefined => {
    const a = localById.get(id);
    const b = remoteById.get(id);
    const inBase = id in baseHash;
    if (a && b) return changed(a, id) || !changed(b, id) ? a : b;
    if (a) return inBase && !changed(a, id) ? undefined : a; // remote deleted it, unless it changed here
    if (b) return inBase && !changed(b, id) ? undefined : b; // deleted here, unless it changed there
    return undefined;
  };

  const out: P[] = [];
  const placed = new Set<string>();
  for (const p of local) {
    const id = idOf(p);
    const value = keep(id);
    if (value !== undefined) out.push(value);
    placed.add(id);
  }
  // Remote-only parts go right after the part they follow on the other device.
  let after: string | null = null;
  for (const p of remote) {
    const id = idOf(p);
    if (!placed.has(id)) {
      const value = keep(id);
      if (value !== undefined) {
        const at = after === null ? 0 : out.findIndex((q) => idOf(q) === after) + 1;
        out.splice(at, 0, value);
        placed.add(id);
      }
    }
    if (out.some((q) => idOf(q) === id)) after = id;
  }
  return out;
}
