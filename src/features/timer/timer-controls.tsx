import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors, Spacing } from '@/constants/theme';
import { formatMinutes, remainingMs, type Run } from '@/features/timer/model';
import type { TimerApi } from '@/features/timer/timer-store';
import { confirmAction } from '@/lib/confirm';

type Tone = 'light' | 'dark';

/** Ending the chain with more than this still to go asks first. */
const CONFIRM_END_MS = 2 * 60_000;

/** +1 perc · pause/play · next. `dark` is for the full-screen night view. */
export function TimerControls({ timer, run, tone = 'light' }: { timer: TimerApi; run: Run; tone?: Tone }) {
  const paused = run.pausedAt !== null;
  const hasNext = run.index + 1 < run.segments.length;
  const dark = tone === 'dark';
  const iconColor = dark ? Colors.night : Colors.bg;
  const sideIcon = Colors.ink;

  return (
    <View style={styles.controls}>
      <SideButton label="+1 perc" tone={tone} onPress={timer.addMinute}>
        <AppText variant="heading" style={{ color: sideIcon }}>
          +1
        </AppText>
      </SideButton>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? 'Folytatás' : 'Szüneteltetés'}
        onPress={paused ? timer.resume : timer.pause}
        style={({ pressed }) => [styles.main, { backgroundColor: Colors.ink }, pressed && styles.pressed]}>
        <Svg width={30} height={30} viewBox="0 0 30 30">
          {paused ? (
            <Path d="M9 5 L25 15 L9 25 Z" fill={iconColor} stroke={iconColor} strokeWidth={3} strokeLinejoin="round" />
          ) : (
            <>
              <Rect x={7} y={5} width={6} height={20} rx={2} fill={iconColor} />
              <Rect x={17} y={5} width={6} height={20} rx={2} fill={iconColor} />
            </>
          )}
        </Svg>
      </Pressable>
      <SideButton
        label={hasNext ? 'Következő' : 'Befejezés'}
        tone={tone}
        onPress={() => {
          const left = remainingMs(run, Date.now());
          if (hasNext || left < CONFIRM_END_MS) return timer.skip();
          confirmAction('Befejezed most?', `Még ${formatMinutes(left / 60_000)} van hátra az utolsó körből.`, 'Befejezés', timer.skip, {
            noLabel: 'Folytatom',
            tone: 'accent',
          });
        }}>
        <Svg width={22} height={22} viewBox="0 0 22 22">
          <Path d="M4 4 L14 11 L4 18 Z" fill={sideIcon} />
          <Rect x={15} y={4} width={3.5} height={14} rx={1.5} fill={sideIcon} />
        </Svg>
      </SideButton>
    </View>
  );
}

function SideButton({ label, tone, onPress, children }: { label: string; tone: Tone; onPress(): void; children: ReactNode }) {
  const dark = tone === 'dark';
  return (
    <View style={styles.side}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [
          styles.sideButton,
          { backgroundColor: dark ? Colors.nightSurface : Colors.surface },
          pressed && styles.pressed,
        ]}>
        {children}
      </Pressable>
      <AppText variant="small" style={{ color: dark ? Colors.nightText : Colors.inkMuted }}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: Spacing.xl },
  side: { alignItems: 'center', gap: 6, width: 84, paddingTop: 10 },
  sideButton: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  main: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  pressed: { transform: [{ scale: 0.94 }] },
});
