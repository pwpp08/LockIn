import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Easing, cancelAnimation, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { addStudy } from '@/features/stats/study-log';
import * as feedback from '@/features/timer/feedback';
import { askForTimerNotifications, syncTimerToSystem } from '@/features/timer/lock-screen';
import * as T from '@/features/timer/model';
import { offerUndo } from '@/lib/undo';
import { loadJson, saveJson } from '@/lib/kv';
import { onSyncedChange } from '@/lib/kv-events';

const DRAFT_KEY = 'timer.draft';
const RUN_KEY = 'timer.run';
const TEMPLATES_KEY = 'timer.templates';
const ACTIVE_TEMPLATE_KEY = 'timer.activeTemplate';
const KEEP_AWAKE_TAG = 'timer';
/** How much of the current run's study time is already in the study log. */
const LOGGED_KEY = 'timer.logged';
const CREDIT_EVERY_MS = 15_000;

/**
 * Puts the run's study time that is not in the study log yet into it, as ending at `at`.
 * Safe to call any number of times: only the new part is added.
 */
function credit(studiedMs: number, at: number) {
  const logged = loadJson<number>(LOGGED_KEY) ?? 0;
  if (studiedMs <= logged) return;
  addStudy(at, studiedMs - logged);
  saveJson(LOGGED_KEY, studiedMs);
}

function initialRun(): { run: T.Run | null; finished: T.Finished | null } {
  const saved = loadJson<T.Run>(RUN_KEY);
  if (!saved) return { run: null, finished: null };
  const t = Date.now();
  // Time studied while the app was closed counts too, each block on the day it ended.
  const settled = T.settle(saved, t, credit);
  if (settled.finished) {
    // Cleared at once, or "Kész!" would come back on every launch.
    saveJson(RUN_KEY, null);
    return { run: null, finished: settled.finished };
  }
  credit(T.studiedSoFar(settled.run, t), settled.run.pausedAt ?? t);
  return { run: settled.run, finished: null };
}

function useTimerState() {
  const [draft, setDraftState] = useState<T.Segment[]>(() => loadJson<T.Segment[]>(DRAFT_KEY) ?? T.defaultChain());
  const [templates, setTemplatesState] = useState<T.Template[]>(() => loadJson<T.Template[]>(TEMPLATES_KEY) ?? []);
  const [activeTemplateId, setActiveState] = useState<string | null>(() => loadJson<string>(ACTIVE_TEMPLATE_KEY));
  const [initial] = useState(initialRun);
  const [run, setRunState] = useState<T.Run | null>(initial.run);
  const [finished, setFinished] = useState<T.Finished | null>(initial.finished);
  const [now, setNow] = useState(() => Date.now());

  /** Remaining share of the current segment, animated smoothly on the UI thread. */
  const fill = useSharedValue(1);
  /** Dome bounce when a segment changes. */
  const bounce = useSharedValue(1);

  const runRef = useRef(run);
  const lastMinuteRef = useRef<number | null>(null);
  const lastCreditRef = useRef(0);

  /**
   * `sync` false: the run only moved on by itself (a segment's time ran out). Android
   * works that out on its own and is ringing for it right now; sending the run again
   * would cancel that alarm.
   */
  const commitRun = useCallback((next: T.Run | null, sync = true) => {
    runRef.current = next;
    setRunState(next);
    saveJson(RUN_KEY, next);
    if (sync) syncTimerToSystem(next);
  }, []);

  // A run restored on launch (or one that ended while the app was closed) reaches Android too.
  useEffect(() => {
    syncTimerToSystem(runRef.current);
  }, []);

  const templatesRef = useRef(templates);
  const activeRef = useRef(activeTemplateId);

  const commitTemplates = useCallback((next: T.Template[]) => {
    templatesRef.current = next;
    setTemplatesState(next);
    saveJson(TEMPLATES_KEY, next);
  }, []);

  // Chains saved on the other device (sync has already stored them here).
  useEffect(
    () =>
      onSyncedChange<T.Template[]>(TEMPLATES_KEY, (next) => {
        templatesRef.current = next;
        setTemplatesState(next);
        // The open template is what is on screen: a stale copy would be saved back over the other device's edit.
        const open = next.find((t) => t.id === activeRef.current);
        if (open) {
          setDraftState(open.segments);
          saveJson(DRAFT_KEY, open.segments);
        }
      }),
    [],
  );

  const setActive = useCallback((id: string | null) => {
    activeRef.current = id;
    setActiveState(id);
    saveJson(ACTIVE_TEMPLATE_KEY, id);
  }, []);

  /** Edits the chain on screen; while a template is open, the edit is saved into it too. */
  const setDraft = useCallback(
    (next: T.Segment[]) => {
      setDraftState(next);
      saveJson(DRAFT_KEY, next);
      const active = activeRef.current;
      if (active) commitTemplates(templatesRef.current.map((t) => (t.id === active ? { ...t, segments: next } : t)));
    },
    [commitTemplates],
  );

  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  /** Takes one block out of the chain, with a moment to take that back. */
  const removeSegment = (id: string) => {
    const index = draft.findIndex((s) => s.id === id);
    if (index < 0) return;
    const segment = draft[index];
    const template = activeRef.current;
    setDraft(draft.filter((s) => s.id !== id));
    offerUndo('Kör törölve', () => {
      // Not into another chain opened meanwhile.
      if (activeRef.current !== template || draftRef.current.some((s) => s.id === id)) return;
      const next = [...draftRef.current];
      next.splice(Math.min(index, next.length), 0, segment);
      setDraft(next);
    });
  };

  const pop = useCallback(() => {
    bounce.set(withSequence(withTiming(1.09, { duration: 140 }), withSpring(1, { damping: 7, stiffness: 180 })));
  }, [bounce]);

  const finish = useCallback(
    (result: T.Finished, natural = false, endedAt = Date.now()) => {
      credit(result.studiedMs, endedAt);
      commitRun(null, !natural);
      setFinished(result);
      feedback.chainDone();
      // The last segment's alarm has rung by now: clear the countdown on Android too.
      if (natural) {
        setTimeout(() => {
          if (runRef.current === null) syncTimerToSystem(null);
        }, 10_000);
      }
    },
    [commitRun],
  );

  // Ticks only while running; the fill animates by itself between ticks.
  const running = run !== null && run.pausedAt === null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const currentRun = runRef.current;
      if (!currentRun) return;

      const settled = T.settle(currentRun, t, credit);
      if (settled.finished) return finish(settled.finished, true, settled.run.segmentStartedAt);
      if (settled.advanced > 0 || t - lastCreditRef.current >= CREDIT_EVERY_MS) {
        lastCreditRef.current = t;
        credit(T.studiedSoFar(settled.run, t), t);
      }
      if (settled.advanced > 0) {
        commitRun(settled.run, false);
        feedback.segmentDone();
        pop();
        return;
      }
      const minute = Math.ceil(T.remainingMs(currentRun, t) / 60_000);
      if (lastMinuteRef.current !== null && minute < lastMinuteRef.current) feedback.minuteTick();
      lastMinuteRef.current = minute;
    }, 250);
    return () => clearInterval(id);
  }, [running, commitRun, finish, pop]);

  // Restart the fill animation whenever the run changes (start, pause, +1, next segment).
  useEffect(() => {
    cancelAnimation(fill);
    if (!run) {
      fill.set(1);
      return;
    }
    const t = Date.now();
    const total = T.segmentMs(T.current(run));
    const left = T.remainingMs(run, t);
    fill.set(left / total);
    if (run.pausedAt === null) fill.set(withTiming(0, { duration: left, easing: Easing.linear }));
  }, [run, fill]);

  // Keep the screen on while a chain runs, so the countdown stays in view.
  useEffect(() => {
    if (!running) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [running]);

  const act = useCallback(
    (fn: (r: T.Run, t: number) => T.Run) => {
      const r = runRef.current;
      if (!r) return;
      const t = Date.now();
      feedback.tap();
      setNow(t);
      commitRun(fn(r, t));
    },
    [commitRun],
  );

  return {
    draft,
    setDraft,
    removeSegment,
    templates,
    activeTemplate: templates.find((t) => t.id === activeTemplateId) ?? null,
    /** A new template from the chain on screen; it stays open for naming and editing. */
    createTemplate: () => {
      const template: T.Template = { id: Math.random().toString(36).slice(2, 10), name: '', segments: draft };
      commitTemplates([...templatesRef.current, template]);
      setActive(template.id);
    },
    openTemplate: (id: string) => {
      const template = templatesRef.current.find((t) => t.id === id);
      if (!template) return;
      setActive(id);
      setDraftState(template.segments);
      saveJson(DRAFT_KEY, template.segments);
    },
    /** Stops saving edits into the open template (the chain on screen stays). */
    closeTemplate: () => setActive(null),
    renameTemplate: (id: string, name: string) =>
      commitTemplates(templatesRef.current.map((t) => (t.id === id ? { ...t, name } : t))),
    deleteTemplate: (id: string) => {
      commitTemplates(templatesRef.current.filter((t) => t.id !== id));
      if (activeRef.current === id) setActive(null);
    },
    run,
    finished,
    now,
    fill,
    bounce,
    /** Starts the draft, or the given segments (which also become the draft). */
    start: (segments: T.Segment[] = draft) => {
      if (segments.length === 0) return;
      if (segments !== draft) setDraft(segments);
      feedback.tap();
      // The first time, the countdown is posted again once notifications are allowed.
      askForTimerNotifications().then(() => syncTimerToSystem(runRef.current));
      const t = Date.now();
      lastMinuteRef.current = null;
      lastCreditRef.current = t;
      saveJson(LOGGED_KEY, 0);
      setFinished(null);
      setNow(t);
      commitRun(T.start(segments, t));
    },
    pause: () =>
      act((r, t) => {
        credit(T.studiedSoFar(r, t), t);
        return T.pause(r, t);
      }),
    resume: () => act(T.resume),
    addMinute: () => act((r) => T.addMinute(r)),
    skip: () => {
      const r = runRef.current;
      if (!r) return;
      const result = T.skip(r, Date.now());
      if (result.finished) return finish(result.finished);
      credit(result.run.studiedMs, Date.now());
      feedback.tap();
      setNow(Date.now());
      commitRun(result.run);
      pop();
      offerUndo('Kör átugorva', () => {
        // Only while the chain is still on the block the skip led to.
        const now = runRef.current;
        if (!now || now.index !== result.run.index || now.segmentStartedAt !== result.run.segmentStartedAt) return;
        setNow(Date.now());
        commitRun(r);
      });
    },
    stop: () => {
      const r = runRef.current;
      if (!r) return;
      finish(T.stop(r, Date.now()));
    },
    dismissFinished: () => setFinished(null),
  };
}

export type TimerApi = ReturnType<typeof useTimerState>;

const TimerContext = createContext<TimerApi | null>(null);

/** One timer for the whole app: the Időzítő tab and the full-screen view show the same run. */
export function TimerProvider({ children }: { children: ReactNode }) {
  const timer = useTimerState();
  return <TimerContext.Provider value={timer}>{children}</TimerContext.Provider>;
}

export function useTimer(): TimerApi {
  const timer = useContext(TimerContext);
  if (!timer) throw new Error('useTimer must be used inside TimerProvider');
  return timer;
}
