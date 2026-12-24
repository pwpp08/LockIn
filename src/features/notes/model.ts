import { addDays, dayKey, parseDayKey } from '@/lib/dates';

export type Importance = 'high' | 'normal' | 'low';
export type BlockType = 'text' | 'heading' | 'task' | 'image';

/** A picture in a note: a file the app keeps (a data URL in the browser), with its size for the layout. */
export type NoteImage = { uri: string; width: number; height: number };

/**
 * One line of a note. Every block carries the task fields, so switching a line
 * between text and task never loses its tick or importance.
 */
export type Block = {
  id: string;
  type: BlockType;
  text: string;
  done: boolean;
  importance: Importance;
  /** 1 for a subtask (a task pulled in under the task above it); missing on older lines. */
  indent?: number;
  /** Category colour key (see categories.ts); missing or null for none. */
  color?: string | null;
  /** Day plan: when the task is planned, in minutes from midnight. Missing or null for unplanned. */
  start?: number | null;
  /** When it should be done, in minutes from midnight; null for "around then" (only a start). */
  end?: number | null;
  /** A notification at `start` on the task's day; only planned, open tasks ring. */
  remind?: boolean;
  /** Set on an image line, which has no text of its own. */
  image?: NoteImage;
};

export type Note = {
  id: string;
  title: string;
  blocks: Block[];
  /**
   * Set on a day's page (the Ma screen), as YYYY-MM-DD. Its tasks are that day's list,
   * the one the app locks read. Free notes (Jegyzetek) have null.
   */
  day: string | null;
  createdAt: number;
  updatedAt: number;
};

export type TaskRef = { note: Note; block: Block };

export const IMPORTANCE_LABEL: Record<Importance, string> = { high: 'Fontos', normal: 'Normál', low: 'Ráér' };
const IMPORTANCE_RANK: Record<Importance, number> = { high: 0, normal: 1, low: 2 };
export const IMPORTANCE_CYCLE: Importance[] = ['normal', 'high', 'low'];

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function newBlock(type: BlockType, from?: Partial<Block>): Block {
  return { id: newId(), type, text: '', done: false, importance: 'normal', ...from };
}

export function isTask(block: Block): boolean {
  return block.type === 'task';
}

/** A line with something in it: text, or a picture. Empty lines are the ones tidied away. */
export function hasContent(block: Block): boolean {
  return block.text.trim() !== '' || (block.type === 'image' && block.image !== undefined);
}

export const indentOf = (block: Block) => (block.type === 'task' ? (block.indent ?? 0) : 0);

/** A task and the subtasks right under it: [start, end) in `blocks`. A subtask alone is its own group. */
export function groupRange(blocks: Block[], index: number): [number, number] {
  const block = blocks[index];
  if (!block || indentOf(block) > 0) return [index, index + 1];
  let end = index + 1;
  while (end < blocks.length && indentOf(blocks[end]) > 0) end++;
  return [index, end];
}

/** Only a task right below another task can become its subtask. */
export function canIndent(blocks: Block[], index: number): boolean {
  return isTask(blocks[index]) && index > 0 && isTask(blocks[index - 1]);
}

/** A subtask must sit under a task: anything else is pulled back out. */
export function normalizeIndents(blocks: Block[]): Block[] {
  let changed = false;
  const out = blocks.map((block, i) => {
    if (!block.indent) return block;
    if (block.type === 'task' && i > 0 && isTask(blocks[i - 1])) return block;
    changed = true;
    return { ...block, indent: 0 };
  });
  return changed ? out : blocks;
}

/** Moves one line (a task takes its subtasks along) from `from` to sit at `to` in the list without it. */
export function moveGroup(blocks: Block[], from: number, to: number): Block[] {
  const [start, end] = groupRange(blocks, from);
  const group = blocks.slice(start, end);
  const rest = [...blocks.slice(0, start), ...blocks.slice(end)];
  // `to` counts single rows of the original list; map it onto the list without the group.
  const target = Math.max(0, Math.min(rest.length, to > from ? Math.max(start, to - (end - start - 1)) : to));
  // Dropped inside another task's subtasks: land after that whole group instead.
  let at = target;
  if (indentOf(group[0]) === 0) while (at < rest.length && at > 0 && indentOf(rest[at]) > 0) at++;
  return normalizeIndents([...rest.slice(0, at), ...group, ...rest.slice(at)]);
}

/**
 * Ticking a task ticks its subtasks with it; ticking the last open subtask ticks
 * the task, and unticking one opens the task again.
 */
export function toggleDone(blocks: Block[], id: string): Block[] {
  const index = blocks.findIndex((b) => b.id === id);
  if (index < 0) return blocks;
  const done = !blocks[index].done;
  const out = [...blocks];
  if (indentOf(out[index]) === 0) {
    const [start, end] = groupRange(out, index);
    for (let i = start; i < end; i++) out[i] = { ...out[i], done };
    return out;
  }
  out[index] = { ...out[index], done };
  let parent = index - 1;
  while (parent >= 0 && indentOf(out[parent]) > 0) parent--;
  if (parent >= 0 && isTask(out[parent])) {
    const [start, end] = groupRange(out, parent);
    const allDone = out.slice(start + 1, end).every((b) => b.done);
    out[parent] = { ...out[parent], done: allDone };
  }
  return out;
}

/**
 * "Rendezés: fontosság": tasks are reordered inside each run of consecutive tasks
 * (one list), important first and the original order kept among equals. Text and
 * headings stay where they are. Only the view changes, never the stored order.
 */
export function sortByImportance(blocks: Block[]): Block[] {
  return sortGroups(blocks, (groups) => [...groups].sort((a, b) => IMPORTANCE_RANK[a[0].importance] - IMPORTANCE_RANK[b[0].importance]));
}

/** Reorders each run of consecutive tasks; a task's subtasks travel with it. */
function sortGroups(blocks: Block[], order: (groups: Block[][]) => Block[][]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < blocks.length) {
    if (!isTask(blocks[i])) {
      out.push(blocks[i++]);
      continue;
    }
    const groups: Block[][] = [];
    while (i < blocks.length && isTask(blocks[i])) {
      const [start, end] = groupRange(blocks, i);
      groups.push(blocks.slice(start, end));
      i = end;
    }
    out.push(...order(groups).flat());
  }
  return out;
}

/** A task planned into the day (it has a start time on the timeline). */
export const isTimed = (block: Block) => isTask(block) && typeof block.start === 'number';

/** "9:00" for 540. */
export function formatMinutes(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** "9:00–10:30", or "kb. 9:00" when only a start is set. */
export function formatTimeRange(block: Pick<Block, 'start' | 'end'>): string {
  if (typeof block.start !== 'number') return '';
  if (typeof block.end !== 'number') return `kb. ${formatMinutes(block.start)}`;
  return `${formatMinutes(block.start)}–${block.end >= 1440 ? '24:00' : formatMinutes(block.end)}`;
}

/**
 * Puts a day's tasks in the order they're planned: inside each run of consecutive
 * tasks, timed tasks (with their subtasks) come first by start time, then the rest
 * in their old order. Notes between lists stay where they are.
 */
export function sortByTime(blocks: Block[]): Block[] {
  const sorted = sortGroups(blocks, (groups) => {
    const timed = groups.filter((g) => isTimed(g[0])).sort((a, b) => (a[0].start ?? 0) - (b[0].start ?? 0));
    return [...timed, ...groups.filter((g) => !isTimed(g[0]))];
  });
  return normalizeIndents(sorted);
}

/**
 * Moves the `from`-th line that `shown` accepts to the `to`-th place among those
 * lines, working on the whole page so hidden lines keep their places and a task
 * keeps its subtasks.
 */
export function moveShown(blocks: Block[], shown: (block: Block) => boolean, from: number, to: number): Block[] {
  const visible = blocks.filter(shown);
  if (!visible[from] || !visible[to] || from === to) return blocks;
  const source = blocks.indexOf(visible[from]);
  const target = blocks.indexOf(visible[to]);
  // moveGroup lands after the target line going down, and before it going up.
  return moveGroup(blocks, source, target);
}

const hasText = (block: Block) => block.text.trim() !== '';

export function dayPage(notes: Note[], day: string): Note | undefined {
  return notes.find((n) => n.day === day);
}

/** The day's tasks that have text, in page order. */
export function dayTasks(notes: Note[], day: string): Block[] {
  return dayPage(notes, day)?.blocks.filter((b) => isTask(b) && hasText(b)) ?? [];
}

const OVERDUE_DAYS = 30;

/** Unticked tasks left on the pages of the last 30 days before `today`. */
export function overdueTasks(notes: Note[], today: string): TaskRef[] {
  const oldest = dayKey(addDays(parseDayKey(today), -OVERDUE_DAYS));
  const refs: TaskRef[] = [];
  for (const note of notes) {
    if (note.day === null || note.day >= today || note.day < oldest) continue;
    for (const block of note.blocks) {
      if (isTask(block) && !block.done && hasText(block)) refs.push({ note, block });
    }
  }
  return refs.sort((a, b) => (a.note.day ?? '').localeCompare(b.note.day ?? ''));
}

export type DayStatus = { total: number; done: number };

/** Done/total per day from `from` for `days` days; what the phone's locks read. */
export function dayStatuses(notes: Note[], from: Date, days: number): Record<string, DayStatus> {
  const out: Record<string, DayStatus> = {};
  for (let i = 0; i < days; i++) out[dayKey(addDays(from, i))] = { total: 0, done: 0 };
  for (const note of notes) {
    const status = note.day === null ? undefined : out[note.day];
    if (!status) continue;
    for (const block of note.blocks) {
      if (!isTask(block) || !hasText(block)) continue;
      status.total += 1;
      if (block.done) status.done += 1;
    }
  }
  return out;
}

export function noteProgress(note: Note): DayStatus {
  const tasks = note.blocks.filter((b) => isTask(b) && b.text.trim() !== '');
  return { total: tasks.length, done: tasks.filter((b) => b.done).length };
}

/** The first line with text, for the notes list. */
export function notePreview(note: Note): string {
  const text = note.blocks.find((b) => b.text.trim() !== '')?.text.trim();
  if (text) return text;
  return note.blocks.some((b) => b.type === 'image') ? 'Kép' : '';
}

/** Every picture the notes point at, so files no note uses any more can be cleared away. */
export function imageUris(notes: Note[]): Set<string> {
  const out = new Set<string>();
  for (const note of notes) for (const block of note.blocks) if (block.image) out.add(block.image.uri);
  return out;
}
