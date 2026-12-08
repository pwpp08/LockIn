import { addDays, dayKey, parseDayKey } from '@/lib/dates';

export type Importance = 'high' | 'normal' | 'low';
export type BlockType = 'text' | 'heading' | 'task';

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

/**
 * "Rendezés: fontosság": tasks are reordered inside each run of consecutive tasks
 * (one list), important first and the original order kept among equals. Text and
 * headings stay where they are. Only the view changes, never the stored order.
 */
export function sortByImportance(blocks: Block[]): Block[] {
  const out: Block[] = [];
  let run: Block[] = [];
  const flush = () => {
    out.push(...[...run].sort((a, b) => IMPORTANCE_RANK[a.importance] - IMPORTANCE_RANK[b.importance]));
    run = [];
  };
  for (const block of blocks) {
    if (isTask(block)) run.push(block);
    else {
      flush();
      out.push(block);
    }
  }
  flush();
  return out;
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
  return note.blocks.find((b) => b.text.trim() !== '')?.text.trim() ?? '';
}
