export type SegmentKind = 'study' | 'break';

export type Segment = {
  id: string;
  kind: SegmentKind;
  minutes: number;
  /** Her own name for the block ("Matek"); empty means the kind's name. */
  name?: string;
  /** Minutes added with "+1 perc" while it ran (already counted in `minutes`). */
  extra?: number;
};

/** A saved chain she can start again, e.g. "Hétköznap délután". */
export type Template = { id: string; name: string; segments: Segment[] };

/**
 * A running chain. Time is derived from timestamps, never from a ticking counter,
 * so it stays correct across pauses, reloads and the app being closed.
 */
export type Run = {
  segments: Segment[];
  index: number;
  /** When the current segment started, shifted forward by pauses. */
  segmentStartedAt: number;
  pausedAt: number | null;
  studiedMs: number;
};

export type Finished = { studiedMs: number; segments: Segment[] };

export const KIND_LABEL: Record<SegmentKind, string> = { study: 'Tanulás', break: 'Szünet' };

export const MIN_MINUTES = 5;
export const MAX_MINUTES = 300;

export function newSegment(kind: SegmentKind, minutes = kind === 'study' ? 45 : 10): Segment {
  return { id: Math.random().toString(36).slice(2, 10), kind, minutes };
}

/** "Matek", or "Tanulás" / "Szünet" for a block she didn't name. */
export function segmentName(segment: Segment): string {
  return segment.name?.trim() || KIND_LABEL[segment.kind];
}

/** The chain a first-time user starts from. */
export function defaultChain(): Segment[] {
  return [newSegment('study', 45), newSegment('break', 10), newSegment('study', 45)];
}

export const segmentMs = (s: Segment) => s.minutes * 60_000;

export function start(segments: Segment[], now: number): Run {
  return { segments, index: 0, segmentStartedAt: now, pausedAt: null, studiedMs: 0 };
}

export function current(run: Run): Segment {
  return run.segments[run.index];
}

export function remainingMs(run: Run, now: number): number {
  const at = run.pausedAt ?? now;
  return Math.max(0, segmentMs(current(run)) - (at - run.segmentStartedAt));
}

/** The chain as it was built: without the minutes added while it ran. */
export function asBuilt(segments: Segment[]): Segment[] {
  return segments.map(({ extra, ...s }) => (extra ? { ...s, minutes: s.minutes - extra } : s));
}

/**
 * Moves past every segment that has already ended (several, if the app was closed).
 * `onSegmentEnd` hears each one with the study total at that moment and when it ended.
 */
export function settle(
  run: Run,
  now: number,
  onSegmentEnd?: (studiedMs: number, endedAt: number) => void,
): { run: Run; advanced: number; finished: Finished | null } {
  if (run.pausedAt !== null) return { run, advanced: 0, finished: null };
  let next = run;
  let advanced = 0;
  while (next.index < next.segments.length && now - next.segmentStartedAt >= segmentMs(current(next))) {
    const seg = current(next);
    next = {
      ...next,
      index: next.index + 1,
      segmentStartedAt: next.segmentStartedAt + segmentMs(seg),
      studiedMs: next.studiedMs + (seg.kind === 'study' ? segmentMs(seg) : 0),
    };
    advanced += 1;
    onSegmentEnd?.(next.studiedMs, next.segmentStartedAt);
  }
  const finished = next.index >= next.segments.length ? { studiedMs: next.studiedMs, segments: asBuilt(next.segments) } : null;
  return { run: next, advanced, finished };
}

export function pause(run: Run, now: number): Run {
  return run.pausedAt === null ? { ...run, pausedAt: now } : run;
}

export function resume(run: Run, now: number): Run {
  if (run.pausedAt === null) return run;
  return { ...run, segmentStartedAt: run.segmentStartedAt + (now - run.pausedAt), pausedAt: null };
}

export function addMinute(run: Run): Run {
  const segments = run.segments.map((s, i) => (i === run.index ? { ...s, minutes: s.minutes + 1, extra: (s.extra ?? 0) + 1 } : s));
  return { ...run, segments };
}

/** Ends the current segment now; the time already spent on a study segment still counts. */
export function skip(run: Run, now: number): { run: Run; finished: Finished | null } {
  const seg = current(run);
  const spent = segmentMs(seg) - remainingMs(run, now);
  const studiedMs = run.studiedMs + (seg.kind === 'study' ? spent : 0);
  const next: Run = { ...run, index: run.index + 1, segmentStartedAt: now, pausedAt: null, studiedMs };
  return next.index >= next.segments.length
    ? { run: next, finished: { studiedMs, segments: asBuilt(run.segments) } }
    : { run: next, finished: null };
}

/** Study time of the whole run so far, the running study segment included. */
export function studiedSoFar(run: Run, now: number): number {
  if (run.index >= run.segments.length) return run.studiedMs;
  const seg = current(run);
  return run.studiedMs + (seg.kind === 'study' ? segmentMs(seg) - remainingMs(run, now) : 0);
}

export function stop(run: Run, now: number): Finished {
  const seg = current(run);
  const spent = segmentMs(seg) - remainingMs(run, now);
  return { studiedMs: run.studiedMs + (seg.kind === 'study' ? spent : 0), segments: asBuilt(run.segments) };
}

/** "45:00", "1:59:59". Rounds up so the clock shows 0:00 only at the very end. */
export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "45 p", "2 ó", "2 ó 55 p". */
export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m} p`;
  return m ? `${h} ó ${m} p` : `${h} ó`;
}

/** "14:05" */
export function formatTimeOfDay(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function totalMinutes(segments: Segment[], kind?: SegmentKind): number {
  return segments.filter((s) => !kind || s.kind === kind).reduce((sum, s) => sum + s.minutes, 0);
}

/** When the whole chain ends if nothing is paused or skipped from here. */
export function endsAt(run: Run, now: number): Date {
  const rest = run.segments.slice(run.index + 1).reduce((sum, s) => sum + segmentMs(s), 0);
  return new Date(now + remainingMs(run, now) + rest);
}

/** The dome's eyes: closed on a break, heavy when paused or in the last stretch, otherwise awake. */
export function domeMood(run: Run, now: number): 'awake' | 'sleepy' | 'resting' {
  const segment = current(run);
  const share = remainingMs(run, now) / segmentMs(segment);
  if (segment.kind === 'break') return 'resting';
  return run.pausedAt !== null || share < 0.1 ? 'sleepy' : 'awake';
}
