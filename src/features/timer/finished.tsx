import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DomeCard } from '@/components/dome-card';
import { PillButton } from '@/components/pill-button';
import { Spacing } from '@/constants/theme';
import { useStudyLog } from '@/features/stats/study-log';
import { formatMinutes, type Finished } from '@/features/timer/model';
import type { TimerApi } from '@/features/timer/timer-store';
import { dayKey } from '@/lib/dates';

export function TimerFinished({ timer, result }: { timer: TimerApi; result: Finished }) {
  const minutes = result.studiedMs / 60_000;
  const todayMs = useStudyLog()[dayKey(new Date())] ?? 0;

  return (
    <>
      <AppText variant="display">Kész!</AppText>
      <DomeCard mood="happy" accessory="partyhat" size={0.62}>
        <AppText variant="title">{minutes >= 1 ? `${formatMinutes(minutes)} tanulás` : 'Ez rövid volt'}</AppText>
        <AppText color="inkMuted">
          {minutes >= 1 ? 'Ennyit tanultál ebben a sorozatban. Igyál egy pohár vizet.' : 'Semmi gond, a következő kör jobban megy majd.'}
        </AppText>
        {todayMs >= 60_000 && (
          <AppText variant="small" color="inkMuted">
            Ma összesen: {formatMinutes(todayMs / 60_000)}
          </AppText>
        )}
      </DomeCard>
      <View style={styles.buttons}>
        <PillButton
          label="Még egy kör ugyanígy"
          onPress={() => timer.start(result.segments)}
        />
        <PillButton label="Új sorozat" kind="outline" onPress={timer.dismissFinished} />
        <PillButton label="Statisztika" kind="outline" onPress={() => router.push('/statisztika')} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: Spacing.sm },
});
