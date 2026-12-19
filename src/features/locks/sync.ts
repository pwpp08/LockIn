import { useEffect, useState } from 'react';

import AppBlocker from '@modules/app-blocker';

import { dayStatuses, dayTasks } from '@/features/notes/model';
import { useNotes } from '@/features/notes/store';
import { addDays, dayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

import { isRuleLocking, minutesOfDay, type LockRule } from './model';
import { useLocks } from './store';

/**
 * Keeps the phone's blocker in step with the notes and the lock rules. The native
 * side decides on its own (even when this app is closed), so it gets the task
 * counts for the coming two weeks, not only today's.
 */
export function useLockSync() {
  const notes = useNotes();
  const { rules, settings } = useLocks();
  const today = useToday();

  useEffect(() => {
    if (!AppBlocker) return;
    const blocker = AppBlocker;
    const timer = setTimeout(() => {
      blocker.setConfig(
        JSON.stringify({
          rules: rules.map((r) => ({
            id: r.id,
            packages: r.packages,
            mode: r.mode,
            startMinutes: minutesOfDay(r.startTime),
            freeMinutes: r.freeMinutes,
            enabled: r.enabled,
          })),
          noTasksNoLock: settings.noTasksNoLock,
          emergencyMinutes: settings.emergencyMinutes,
          dndWhileLocked: settings.dndWhileLocked,
        }),
      );
      blocker.setDayStatus(JSON.stringify(dayStatuses(notes, addDays(today, -1), 16)));
      const open = dayTasks(notes, dayKey(today))
        .filter((block) => !block.done)
        .map((block) => ({ text: block.text.trim(), importance: block.importance }));
      blocker.setTodayTasks(JSON.stringify({ date: dayKey(today), tasks: open }));
    }, 300);
    return () => clearTimeout(timer);
  }, [notes, rules, settings, today]);
}

/** A clock that ticks every 30 s, for "12 perc maradt" and from-time locks. */
export function useNowTick(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export type RuleState = { rule: LockRule; locking: boolean; usedMinutes: number };

/** Each rule with whether it's shut right now. */
export function useRuleStates(): RuleState[] {
  const notes = useNotes();
  const { rules, settings } = useLocks();
  const today = useToday();
  const now = useNowTick();
  const status = dayStatuses(notes, today, 1)[dayKey(today)];
  return rules.map((rule) => {
    const usedMinutes = rule.mode === 'free_minutes' && AppBlocker ? AppBlocker.getUsedMinutes(rule.id) : 0;
    return { rule, usedMinutes, locking: isRuleLocking(rule, status, settings, now, usedMinutes) };
  });
}
