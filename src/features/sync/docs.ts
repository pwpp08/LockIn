import type { CalendarEvent } from '@/features/calendar/events';
import type { Block, Note } from '@/features/notes/model';
import type { Template } from '@/features/timer/model';

import { hashOf, mergeParts, type ItemDoc, type ItemRules } from './merge';

/**
 * A store that syncs item by item. `decode` turns what is saved on the device
 * into a list of items; `encode` turns the list back.
 */
export type ItemStore<T> = {
  kind: 'items';
  key: string;
  rules: ItemRules<T>;
  decode(stored: unknown): T[];
  encode(list: T[]): unknown;
};

/**
 * A store where each device keeps its own numbers and the screen shows the sum
 * (study time: an hour studied on the phone and one on the tablet are two hours).
 * The other devices' copies are saved under `othersKey`.
 */
export type PerDeviceStore = { kind: 'perDevice'; key: string; othersKey: string };

export type SyncedStore = ItemStore<any> | PerDeviceStore;

const asArray = <T>(stored: unknown): T[] => (Array.isArray(stored) ? (stored as T[]) : []);

const notes: ItemStore<Note> = {
  kind: 'items',
  key: 'notes.v1',
  decode: asArray,
  encode: (list) => list,
  rules: {
    idOf: (note) => note.id,
    newFirst: true,
    parts: (note) => [{ id: '#title', value: note.title }, ...note.blocks.map((b) => ({ id: b.id, value: b }))],
    // Ticking a task on the phone while writing on the tablet: both lines survive.
    mergeBoth(local, remote, base) {
      // The title is one part too: the side that changed it wins.
      const title = base && hashOf(local.title) === base['#title'] ? remote.title : local.title;
      return {
        ...local,
        title,
        updatedAt: Math.max(local.updatedAt, remote.updatedAt),
        blocks: mergeParts<Block>(local.blocks, remote.blocks, (b) => b.id, base),
      };
    },
    normalize: oneDayPagePerDay,
  },
};

/**
 * Two devices can each start a page for the same day before they sync. The
 * older page keeps both pages' lines and the newer one goes, the same way on
 * every device, so the Ma screen never hides half of a day's tasks.
 */
function oneDayPagePerDay(doc: ItemDoc<Note>) {
  const byDay = new Map<string, string[]>();
  for (const [id, entry] of Object.entries(doc.items)) {
    if (entry.v.day) byDay.set(entry.v.day, [...(byDay.get(entry.v.day) ?? []), id]);
  }
  for (const ids of byDay.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => doc.items[a].v.createdAt - doc.items[b].v.createdAt || (a < b ? -1 : 1));
    const [keepId, ...rest] = ids;
    const keep = doc.items[keepId];
    const blocks = [...keep.v.blocks];
    const seen = new Set(blocks.map((b) => b.id));
    let t = keep.t;
    for (const id of rest) {
      const other = doc.items[id];
      for (const b of other.v.blocks) {
        if (seen.has(b.id)) {
          // The same line on both pages: the page changed later knows its tick.
          if (other.t > keep.t) blocks[blocks.findIndex((x) => x.id === b.id)] = b;
          continue;
        }
        seen.add(b.id);
        blocks.push(b);
      }
      t = Math.max(t, other.t);
      doc.dead[id] = Math.max(doc.dead[id] ?? 0, other.t);
      delete doc.items[id];
    }
    doc.items[keepId] = { v: { ...keep.v, blocks, updatedAt: Math.max(keep.v.updatedAt, t) }, t };
    doc.order.ids = doc.order.ids.filter((id) => !rest.includes(id));
  }
}

const events: ItemStore<CalendarEvent> = {
  kind: 'items',
  key: 'events.v1',
  decode: asArray,
  encode: (list) => list,
  rules: { idOf: (e) => e.id },
};

const templates: ItemStore<Template> = {
  kind: 'items',
  key: 'timer.templates',
  decode: asArray,
  encode: (list) => list,
  rules: { idOf: (t) => t.id },
};

type Category = { id: string; name: string };

const categories: ItemStore<Category> = {
  kind: 'items',
  key: 'categories.v1',
  decode: (stored) =>
    stored && typeof stored === 'object' ? Object.entries(stored as Record<string, string>).map(([id, name]) => ({ id, name })) : [],
  encode: (list) => Object.fromEntries(list.map((c) => [c.id, c.name])),
  rules: { idOf: (c) => c.id },
};

const studyLog: PerDeviceStore = { kind: 'perDevice', key: 'study.log.v1', othersKey: 'study.log.others.v1' };

/**
 * What goes between devices. Lock rules, timer sounds and the running timer stay
 * on each device: the apps to lock differ between a phone and a tablet.
 */
export const SYNCED: SyncedStore[] = [notes, events, templates, categories, studyLog];
