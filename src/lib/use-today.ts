import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { addDays, dayKey, startOfDay } from '@/lib/dates';

/** Today's date, updated at midnight and whenever the app comes back to the front. */
export function useToday(): Date {
  const [today, setToday] = useState(() => startOfDay(new Date()));

  useEffect(() => {
    const check = () =>
      setToday((prev) => {
        const now = startOfDay(new Date());
        return dayKey(now) === dayKey(prev) ? prev : now;
      });
    const untilMidnight = addDays(startOfDay(new Date()), 1).getTime() - Date.now() + 1000;
    const timer = setTimeout(check, untilMidnight);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [today]);

  return today;
}
