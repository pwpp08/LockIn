import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { KeyboardStickyView, useKeyboardState } from 'react-native-keyboard-controller';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { current, formatClock, remainingMs, segmentName } from '@/features/timer/model';
import { useTimer } from '@/features/timer/timer-store';
import { takeUndo, useUndo } from '@/lib/undo';

/** Room a scroll view leaves so its last line can be read above the dock. */
export const DOCK_SPACE = 64;
/** Kept between the bar and the keyboard, so it clears the editing toolbar. */
const ABOVE_KEYBOARD = 112;

/**
 * The one strip at the bottom of a screen. It holds one thing: the undo for a
 * delete just made, else the screen's own button, else the running timer.
 */
export function Dock({ bottom, children, timerPill = false }: { bottom: number; children?: ReactNode; timerPill?: boolean }) {
  const undo = useUndo();
  const typing = useKeyboardState((state) => state.isVisible);
  // While typing only the undo stays; anything else would crowd the toolbar.
  if (!undo && typing && Platform.OS !== 'web') return null;
  const content = undo ? <UndoBar /> : (children ?? (timerPill ? <TimerPill /> : null));
  if (!content) return null;

  const inner = (
    <View pointerEvents="box-none" style={styles.inner}>
      {content}
    </View>
  );
  // In a browser there is no on-screen keyboard to ride on.
  if (Platform.OS === 'web') {
    return (
      <View pointerEvents="box-none" style={[styles.dock, { bottom }]}>
        {inner}
      </View>
    );
  }
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: bottom - ABOVE_KEYBOARD }} style={[styles.dock, { bottom }]} pointerEvents="box-none">
      {inner}
    </KeyboardStickyView>
  );
}

/** "Törölve · Visszavonás"; nothing when there is nothing to take back. */
export function UndoBar() {
  const undo = useUndo();
  if (!undo) return null;
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <AppText numberOfLines={1} style={styles.flex}>
        {undo.label}
      </AppText>
      <Pressable accessibilityRole="button" onPress={takeUndo} hitSlop={8} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <AppText variant="bodyStrong" color="onAccent">
          Visszavonás
        </AppText>
      </Pressable>
    </View>
  );
}

/** The running timer, so leaving its screen never looks like stopping it. */
function TimerPill() {
  const { run, now } = useTimer();
  if (!run) return null;
  const paused = run.pausedAt !== null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Futó időzítő megnyitása"
      onPress={() => router.push('/fokusz')}
      style={({ pressed }) => [styles.bar, pressed && styles.pressed]}>
      <View style={[styles.dot, { backgroundColor: current(run).kind === 'study' ? Colors.blue : Colors.olive }]} />
      <AppText numberOfLines={1} style={styles.flex}>
        {segmentName(current(run))} · {formatClock(remainingMs(run, now))}
        {paused ? ' · szünetel' : ''}
      </AppText>
      <AppText variant="small" color="blue" style={styles.open}>
        Megnyitás ›
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dock: { position: 'absolute', left: 0, right: 0, paddingHorizontal: Spacing.md, alignItems: 'center' },
  inner: { width: '100%', maxWidth: 480 },
  bar: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingLeft: Spacing.md,
    paddingRight: 6,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  open: { paddingRight: Spacing.sm },
  action: { height: 36, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Colors.blue, justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
