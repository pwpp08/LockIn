import { Colors } from '@/constants/theme';
import { eventsOn, type CalendarEvent } from '@/features/calendar/events';

import { colorOf } from './categories';
import type { DialArc } from './day-dial';
import { dayPage, formatMinutes, indentOf, isTask, isTimed, type Block, type Note } from './model';

const STEP = 15;
/** A task with only a start ("around 9") is drawn this long on the dial. */
const ROUGH_LENGTH = 30;

/** Top-level tasks with text: the ones that can be planned into the day. */
export const plannable = (blocks: Block[]) => blocks.filter((b) => isTask(b) && indentOf(b) === 0 && b.text.trim() !== '');

const endOf = (b: Block) => (typeof b.end === 'number' ? b.end : (b.start ?? 0) + ROUGH_LENGTH);

/** One thing on the day: a planned task, or a calendar event's part on this day. */
export type Item =
  | { kind: 'task'; id: string; block: Block; start: number; end: number }
  | { kind: 'event'; id: string; event: CalendarEvent; start: number; end: number };

export const titleOf = (item: Item) => (item.kind === 'task' ? item.block.text : item.event.title || 'Esemény');
export const colorOfItem = (item: Item) => colorOf(item.kind === 'task' ? item.block.color : item.event.color) ?? Colors.blue;
/** Muted events and ticked tasks don't count as "next up". */
export const quiet = (item: Item) => (item.kind === 'task' ? item.block.done === true : item.event.muted === true);
export const rangeOf = (start: number, end: number) => `${formatMinutes(start)}–${end >= 1440 ? '24:00' : formatMinutes(end)}`;

const toMinutes = (time: string | null, fallback: number) => {
  if (!time) return fallback;
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** The timed events on `day`; one that runs over midnight shows its part on this day. */
function eventItems(events: CalendarEvent[], day: string): Item[] {
  return eventsOn(events, day)
    // One that ends at 00:00 is over before this day begins.
    .filter((e) => !e.allDay && !(e.start !== day && e.end === day && e.endTime === '00:00'))
    .map((event) => {
      const start = event.start === day ? toMinutes(event.startTime, 0) : 0;
      const end = event.end === day ? toMinutes(event.endTime, 1440) : 1440;
      return { kind: 'event' as const, id: event.id, event, start, end: Math.max(end, start + STEP) };
    });
}

/** Everything timed on one day: planned tasks and events, by start. */
export function dayItems(notes: Note[], events: CalendarEvent[], day: string): Item[] {
  const tasks = plannable(dayPage(notes, day)?.blocks ?? []).filter(isTimed);
  return [
    ...tasks.map((block) => ({ kind: 'task' as const, id: block.id, block, start: block.start ?? 0, end: endOf(block) })),
    ...eventItems(events, day),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Gives overlapping items lanes (rings of the dial, outer first); every item in a
 * cluster of overlapping ones shares the cluster's lane count.
 */
function withLanes(items: Item[]): { item: Item; lane: number; lanes: number }[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: { item: Item; lane: number; lanes: number }[] = [];
  let cluster: { item: Item; lane: number; lanes: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    cluster.forEach((c) => (c.lanes = laneEnds.length));
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = item.end;
    clusterEnd = Math.max(clusterEnd, item.end);
    cluster.push({ item, lane, lanes: 0 });
  }
  close();
  return out;
}

export function toArcs(items: Item[]): DialArc[] {
  return withLanes(items).map(({ item, lane, lanes }) => ({
    id: item.id,
    start: item.start,
    end: item.end,
    color: colorOfItem(item),
    dim: quiet(item),
    rough: item.kind === 'task' && typeof item.block.end !== 'number',
    lane,
    lanes,
  }));
}


/** "1 ó 37 p", "45 p", "2 ó". */
export function formatSpan(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return '<1 p';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest} p`;
  return rest === 0 ? `${h} ó` : `${h} ó ${rest} p`;
}
