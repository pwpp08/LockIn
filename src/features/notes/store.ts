import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { formatDayTitle, parseDayKey } from '@/lib/dates';
import { loadJson, saveJson } from '@/lib/kv';
import { onFlushRequest, onSyncedChange } from '@/lib/kv-events';

import { sweepUnusedImages } from './images';

import {
  groupRange,
  hasContent,
  imageUris,
  indentOf,
  newBlock,
  newId,
  normalizeIndents,
  sortByTime,
  toggleDone,
  type Block,
  type Note,
} from './model';

const KEY = 'notes.v1';
const SAVE_DELAY = 400;

let notes: Note[] = migrate(loadJson<Note[]>(KEY) ?? []);
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

// Pictures of deleted lines and notes stay on disk until the next start, then go.
setTimeout(() => sweepUnusedImages(imageUris(notes)), 5000);

function newDayPage(day: string, blocks: Block[]): Note {
  const now = Date.now();
  return { id: newId(), title: formatDayTitle(parseDayKey(day)), blocks, day, createdAt: now, updatedAt: now };
}

/**
 * The first build let a task in any note carry a day. Now a day's tasks live on
 * that day's page, so dated tasks move there and the field goes away.
 */
function migrate(saved: Note[]): Note[] {
  type Legacy = Block & { date?: string | null };
  const out = saved.map((note) => ({ ...note, blocks: [...note.blocks] }));
  const pageFor = (day: string) => {
    let page = out.find((n) => n.day === day);
    if (!page) {
      page = newDayPage(day, []);
      out.push(page);
    }
    return page;
  };
  for (const note of [...out]) {
    const keep: Block[] = [];
    for (const raw of note.blocks as Legacy[]) {
      const { date, ...block } = raw;
      if (date && block.type === 'task' && note.day !== date) pageFor(date).blocks.push(block);
      else keep.push(block);
    }
    note.blocks = keep;
  }
  return out;
}

function flush() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  saveJson(KEY, notes);
}

// Typing changes the notes on every key, so writes are batched; leaving the app saves at once.
// Only when something is waiting: a second browser tab left open holds older notes,
// and writing them back on hide would undo what was typed in this one.
AppState.addEventListener('change', (state) => {
  if (state !== 'active' && saveTimer) flush();
});

// Another tab of the web app saved: show that, unless this one is in the middle of saving.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY || saveTimer) return;
    notes = loadJson<Note[]>(KEY) ?? [];
    listeners.forEach((listener) => listener());
  });
}

// Sync reads the device copy, so it first saves what is still waiting in the batch.
onFlushRequest(() => {
  if (saveTimer) flush();
});

// Changes from the other device (already saved on this one by sync).
onSyncedChange<Note[]>(KEY, (next) => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  notes = next;
  listeners.forEach((listener) => listener());
});

function commit(next: Note[]) {
  notes = next;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, SAVE_DELAY);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** All notes, newest edit first. Re-renders on any change. */
export function useNotes(): Note[] {
  return useSyncExternalStore(subscribe, () => notes, () => notes);
}

export function getNote(id: string): Note | undefined {
  return notes.find((n) => n.id === id);
}

export function getDayPage(day: string): Note | undefined {
  return notes.find((n) => n.day === day);
}

export function useNote(id: string): Note | undefined {
  const all = useNotes();
  return all.find((n) => n.id === id);
}

function touch(note: Note, change: Partial<Note>): Note {
  return { ...note, ...change, updatedAt: Date.now() };
}

function withNote(id: string, change: (note: Note) => Partial<Note>) {
  commit(notes.map((n) => (n.id === id ? touch(n, change(n)) : n)));
}

/** The page without the lines in `ids`; a subtask whose task is one of them steps out. */
function without(blocks: Block[], ids: Set<string>): Block[] {
  let parentLeft = false;
  const out: Block[] = [];
  for (const block of blocks) {
    if (indentOf(block) === 0) parentLeft = ids.has(block.id);
    if (ids.has(block.id)) continue;
    out.push(parentLeft && indentOf(block) > 0 ? { ...block, indent: 0 } : block);
  }
  return normalizeIndents(out);
}

export const NotesStore = {
  /** A new note with one empty text line, placed first in the list. */
  create(): Note {
    const now = Date.now();
    const note: Note = { id: newId(), title: '', blocks: [newBlock('text')], day: null, createdAt: now, updatedAt: now };
    commit([note, ...notes]);
    return note;
  },

  /** Jegyzetek list: free notes in the order she dragged them into (day pages keep their place). */
  reorderFree(ids: string[]) {
    const free = ids.map((id) => notes.find((n) => n.id === id)).filter((n): n is Note => n !== undefined);
    commit([...free, ...notes.filter((n) => !ids.includes(n.id))]);
  },

  remove(id: string) {
    commit(notes.filter((n) => n.id !== id));
  },

  /** Leaving a note that was opened but never written in doesn't leave an empty card behind. */
  removeIfEmpty(id: string) {
    const note = notes.find((n) => n.id === id);
    if (note && note.title.trim() === '' && !note.blocks.some(hasContent)) {
      commit(notes.filter((n) => n.id !== id));
    }
  },

  setTitle(id: string, title: string) {
    withNote(id, () => ({ title }));
  },

  setBlocks(id: string, blocks: Block[]) {
    withNote(id, () => ({ blocks }));
  },

  updateBlock(noteId: string, blockId: string, change: Partial<Block>) {
    withNote(noteId, (n) => ({ blocks: n.blocks.map((b) => (b.id === blockId ? { ...b, ...change } : b)) }));
  },

  toggleTask(noteId: string, blockId: string) {
    withNote(noteId, (n) => ({ blocks: toggleDone(n.blocks, blockId) }));
  },

  /**
   * Reschedules a line: it leaves its note or day page (a task takes its subtasks)
   * and goes to the end of `day`'s page.
   */
  moveGroupToDay(fromNoteId: string, blockId: string, day: string) {
    const from = notes.find((n) => n.id === fromNoteId);
    if (!from || from.day === day) return;
    const index = from.blocks.findIndex((b) => b.id === blockId);
    if (index < 0) return;
    const [start, end] = groupRange(from.blocks, index);
    const group = from.blocks.slice(start, end).map((b, i) => (i === 0 && b.indent ? { ...b, indent: 0 } : b));
    const left = normalizeIndents([...from.blocks.slice(0, start), ...from.blocks.slice(end)]);
    let next = notes.map((n) => (n.id === from.id ? touch(n, { blocks: left }) : n));
    const page = next.find((n) => n.day === day);
    if (page) next = next.map((n) => (n === page ? touch(n, { blocks: sortByTime([...n.blocks.filter(hasContent), ...group]) }) : n));
    else next = [newDayPage(day, group), ...next];
    commit(next);
  },

  /** Replaces a day page's lines, creating the page on its first line. */
  setDayBlocks(day: string, blocks: Block[]) {
    const page = notes.find((n) => n.day === day);
    if (page) withNote(page.id, () => ({ blocks }));
    else commit([newDayPage(day, blocks), ...notes]);
  },

  /** "Áthozás mára": unticked tasks leave their old pages and go to the end of `day`'s page. */
  moveTasksToDay(refs: { noteId: string; blockId: string }[], day: string) {
    const ids = new Set(refs.map((r) => r.blockId));
    // A subtask whose task stays behind (ticked) arrives as a task of its own.
    const moved = notes.flatMap((n) =>
      n.blocks
        .filter((b) => ids.has(b.id))
        .map((b) => {
          if (indentOf(b) === 0) return b;
          const i = n.blocks.indexOf(b);
          let parent = i - 1;
          while (parent >= 0 && indentOf(n.blocks[parent]) > 0) parent--;
          return parent >= 0 && ids.has(n.blocks[parent].id) ? b : { ...b, indent: 0 };
        }),
    );
    let next = notes.map((n) => (n.blocks.some((b) => ids.has(b.id)) ? touch(n, { blocks: without(n.blocks, ids) }) : n));
    const page = next.find((n) => n.day === day);
    if (page) next = next.map((n) => (n === page ? touch(n, { blocks: sortByTime([...n.blocks.filter(hasContent), ...moved]) }) : n));
    else next = [newDayPage(day, sortByTime(moved)), ...next];
    commit(next);
  },
};
