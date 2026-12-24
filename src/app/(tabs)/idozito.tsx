import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { TimerBuilder } from '@/features/timer/builder';
import { TimerFinished } from '@/features/timer/finished';
import { useTimer } from '@/features/timer/timer-store';

export default function TimerScreen() {
  const timer = useTimer();
  const running = timer.run !== null && !timer.finished;

  // A running chain only has the full-screen view: starting one, or coming back to this tab, opens it.
  useFocusEffect(
    useCallback(() => {
      if (running) router.push('/fokusz');
    }, [running]),
  );

  return (
    <Screen
      dock={
        !timer.finished && !running ? (
          <PillButton label="Indítás" disabled={timer.draft.length === 0} onPress={() => timer.start()} />
        ) : undefined
      }>
      {timer.finished ? (
        <TimerFinished timer={timer} result={timer.finished} />
      ) : running ? null : (
        <TimerBuilder timer={timer} />
      )}
    </Screen>
  );
}
