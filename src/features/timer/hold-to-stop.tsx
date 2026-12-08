import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors } from '@/constants/theme';

const HOLD_MS = 3000;
const SIZE = 56;
const RING = 3.5;
const RADIUS = (SIZE - RING) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * A red ✕ that ends the session only when held for 3 seconds: a ring fills around
 * it while you hold, and runs back if you let go early.
 */
export function HoldToStop({ onStop, onLetGoEarly }: { onStop(): void; onLetGoEarly(): void }) {
  const progress = useSharedValue(0);

  const begin = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    cancelAnimation(progress);
    progress.set(
      withTiming(1, { duration: HOLD_MS * (1 - progress.get()), easing: Easing.linear }, (finished) => {
        if (finished) scheduleOnRN(onStop);
      }),
    );
  };

  const release = () => {
    if (progress.get() >= 1) return;
    onLetGoEarly();
    cancelAnimation(progress);
    progress.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
  };

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: CIRCUMFERENCE * (1 - progress.get()),
  }));
  const buttonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + progress.get() * 0.12 }],
  }));

  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Leállítás"
        accessibilityHint="Tartsd lenyomva 3 másodpercig"
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={onStop}
        onPressIn={begin}
        onPressOut={release}
        hitSlop={12}>
        <Animated.View style={[styles.button, buttonStyle]}>
          <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
            <AnimatedCircle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              stroke={Colors.danger}
              strokeWidth={RING}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={CIRCUMFERENCE}
              animatedProps={ringProps}
              // Start the ring at the top, going clockwise.
              transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            />
          </Svg>
          <View style={styles.inner}>
            <Svg width={22} height={22} viewBox="0 0 22 22">
              <Path d="M5 5 L17 17 M17 5 L5 17" stroke={Colors.danger} strokeWidth={3} strokeLinecap="round" />
            </Svg>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  button: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: SIZE - RING * 2 - 6,
    height: SIZE - RING * 2 - 6,
    borderRadius: SIZE,
    backgroundColor: Colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
