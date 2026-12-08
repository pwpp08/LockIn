import { StyleSheet, View } from 'react-native';
import Animated, { LinearTransition, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Colors, Radius } from '@/constants/theme';
import { formatMinutes, type Segment } from '@/features/timer/model';

type Props = {
  segments: Segment[];
  /** Index of the running segment; omit when the chain isn't running. */
  index?: number;
  fill?: SharedValue<number>;
  height?: number;
};

/**
 * The whole chain at a glance: segments sized by length, finished ones shrink to a
 * tick, and the current one drains along with the timer.
 */
export function ChainStrip({ segments, index = -1, fill, height = 40 }: Props) {
  return (
    <View style={[styles.strip, { height }]}>
      {segments.map((segment, i) => (
        <StripSegment
          key={segment.id}
          segment={segment}
          state={i < index ? 'done' : i === index ? 'current' : 'next'}
          fill={i === index ? fill : undefined}
          showLabel={height >= 28}
        />
      ))}
    </View>
  );
}

function StripSegment({
  segment,
  state,
  fill,
  showLabel,
}: {
  segment: Segment;
  state: 'done' | 'current' | 'next';
  fill?: SharedValue<number>;
  showLabel: boolean;
}) {
  const strong = segment.kind === 'study' ? Colors.blue : Colors.olive;
  const soft = segment.kind === 'study' ? Colors.blueSoft : Colors.oliveSoft;

  const remaining = useAnimatedStyle(() => ({ width: `${(fill ? fill.get() : 1) * 100}%` }));

  return (
    <Animated.View
      layout={LinearTransition.duration(320)}
      style={[
        styles.segment,
        { minWidth: showLabel ? 46 : 6 },
        state === 'done' ? (showLabel ? styles.done : styles.doneThin) : { flex: segment.minutes },
        { backgroundColor: state === 'next' ? strong : soft },
      ]}>
      {state === 'current' && <Animated.View style={[styles.remaining, { backgroundColor: strong }, remaining]} />}
      {showLabel && (
        <AppText variant="small" color={state === 'next' ? 'onAccent' : 'ink'} numberOfLines={1} style={styles.label}>
          {state === 'done' ? '✓' : formatMinutes(segment.minutes)}
        </AppText>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 4 },
  segment: {
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  done: { width: 28, minWidth: 28, flexGrow: 0 },
  doneThin: { width: 6, flexGrow: 0 },
  remaining: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  label: { paddingHorizontal: 6 },
});
