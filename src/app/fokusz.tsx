import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { UndoBar } from '@/components/dock';
import { Dome } from '@/components/dome';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { ChainStrip } from '@/features/timer/chain-strip';
import {
  KIND_LABEL,
  segmentName,
  current,
  formatClock,
  formatMinutes,
  formatTimeOfDay,
  domeMood,
  remainingMs,
  type Run,
} from '@/features/timer/model';
import { HoldToStop } from '@/features/timer/hold-to-stop';
import { requestUnlock, useDeviceLocked } from '@/features/timer/lock-screen';
import { RollingClock } from '@/features/timer/rolling-clock';
import { TimerControls } from '@/features/timer/timer-controls';
import { useTimer, type TimerApi } from '@/features/timer/timer-store';
import { enterBrowserFullscreen, exitBrowserFullscreen } from '@/lib/fullscreen';

/** The chain ended: back to the Időzítő tab, where the finish screen waits. */
function close() {
  exitBrowserFullscreen();
  if (router.canGoBack()) router.back();
  else router.replace('/idozito');
}

/**
 * Leaves the running timer for the rest of the app (to tick tasks, say). It lands on
 * Ma: the Időzítő tab would open this view again while the chain runs.
 */
function leaveToApp() {
  exitBrowserFullscreen();
  router.dismissTo('/');
}

/**
 * Full-screen night view of the running timer, the only view of it. On Android this
 * same screen shows over the lock screen while a chain runs; nothing else of the app
 * is reachable from there.
 */
export default function FocusScreen() {
  const timer = useTimer();
  const run = timer.run;
  const locked = useDeviceLocked();

  // Back over the lock screen does nothing; otherwise it goes to the app (not to Időzítő, which would reopen this).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!locked) leaveToApp();
      return true;
    });
    return () => sub.remove();
  }, [locked]);

  useEffect(() => {
    enterBrowserFullscreen();
    return exitBrowserFullscreen;
  }, []);

  // The chain ended (or was never running): go back, where the finish screen waits.
  useEffect(() => {
    if (!run) close();
  }, [run]);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {run && <FocusRun timer={timer} run={run} locked={locked} />}
    </View>
  );
}

function FocusRun({ timer, run, locked }: { timer: TimerApi; run: Run; locked: boolean }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // A tablet on its side: the dome on the left, the clock and buttons on the right.
  const side = width > height && width >= 900;
  const domeWidth = side ? Math.min(width * 0.46, height * 1.2, 620) : Math.min(width, 560);
  const clockSize = side ? Math.min(width * 0.12, height * 0.16, 150) : Math.min(width * 0.25, height * 0.13, 150);

  const segment = current(run);
  const next = run.segments[run.index + 1];
  const paused = run.pausedAt !== null;
  const left = remainingMs(run, timer.now);
  const isStudy = segment.kind === 'study';

  const bounceStyle = useAnimatedStyle(() => ({
    transform: [{ scale: timer.bounce.get() }],
  }));

  // A short tap on ✕ explains itself for a moment, where the status line is.
  const [stopHint, setStopHint] = useState(false);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showStopHint = () => {
    setStopHint(true);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setStopHint(false), 2800);
  };
  useEffect(
    () => () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  return (
    <View style={side ? styles.sideBySide : styles.stacked}>
      <View
        style={[
          styles.content,
          { paddingTop: insets.top + Spacing.md },
          side && { paddingBottom: insets.bottom + Spacing.lg, paddingRight: insets.right + Spacing.lg },
        ]}>
        <View style={styles.topBar}>
          {locked ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Feloldás"
              onPress={requestUnlock}
              hitSlop={8}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <Svg width={20} height={20} viewBox="0 0 20 20" fill="none">
                <Path
                  d="M5 9 H15 V17 H5 Z M7 9 V6.5 A3 3 0 0 1 13 6.5"
                  stroke={Colors.ink}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Vissza az appba"
              onPress={leaveToApp}
              hitSlop={8}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <Svg width={20} height={20} viewBox="0 0 20 20" fill="none">
                <Path
                  d="M8 3 V8 H3 M12 3 V8 H17 M17 12 H12 V17 M3 12 H8 V17"
                  stroke={Colors.ink}
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </Pressable>
          )}
          <AppText variant="small" style={styles.dim}>
            {run.index + 1} / {run.segments.length}. kör
          </AppText>
        </View>

        {/* Room for the stop button, so pausing doesn't shift the clock. */}
        <View style={styles.stopSlot}>{paused ? <HoldToStop onStop={timer.stop} onLetGoEarly={showStopHint} /> : <UndoBar />}</View>

        <View style={styles.clockBlock}>
          <AppText variant="heading" style={styles.light}>
            {segmentName(segment)}
          </AppText>
          <RollingClock text={formatClock(left)} size={clockSize} color={Colors.ink} />
          <AppText style={styles.dim}>
            {stopHint && paused ? (
              'Tartsd lenyomva 3 másodpercig a leállításhoz'
            ) : (
              <>
                {paused ? 'Szünetel' : `Vége ${formatTimeOfDay(new Date(timer.now + left))}-kor`}
                {next
                  ? ` · utána ${next.name?.trim() || KIND_LABEL[next.kind].toLowerCase()} ${formatMinutes(next.minutes)}`
                  : ' · utolsó kör'}
              </>
            )}
          </AppText>
        </View>

        <View style={styles.strip}>
          <ChainStrip segments={run.segments} index={run.index} fill={timer.fill} height={10} />
        </View>

        <View style={styles.spacer} />

        <TimerControls timer={timer} run={run} tone="dark" />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? 'Folytatás' : 'Szüneteltetés'}
        onPress={paused ? timer.resume : timer.pause}
        style={[styles.domeArea, side && styles.domeAreaSide]}>
        <Animated.View style={[styles.domeWrap, bounceStyle]}>
          <Dome
            width={domeWidth}
            fill={timer.fill}
            emptyColor={isStudy ? Colors.nightBlue : Colors.nightOlive}
            outline={Colors.nightOutline}
            mood={domeMood(run, timer.now)}
            look={Math.sin(timer.now / 5000)}
            accessory={isStudy ? 'gradcap' : 'cup'}
          />
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.night },
  content: { flex: 1, paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.nightSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopSlot: {
    height: 60,
    marginVertical: -Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clockBlock: { alignItems: 'center', gap: Spacing.sm },
  strip: { width: '100%', maxWidth: 420, alignSelf: 'center' },
  spacer: { flex: 1 },
  stacked: { flex: 1 },
  // Row-reversed: the dome (second in the tree) sits on the left.
  sideBySide: { flex: 1, flexDirection: 'row-reverse' },
  domeArea: { alignItems: 'center', marginTop: Spacing.lg },
  domeAreaSide: { flex: 1, justifyContent: 'flex-end', marginTop: 0 },
  domeWrap: { transformOrigin: 'bottom' },
  light: { color: Colors.ink },
  dim: { color: Colors.nightText, textAlign: 'center' },
  pressed: { transform: [{ scale: 0.94 }] },
});
