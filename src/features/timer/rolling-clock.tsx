import { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Colors, Fonts } from '@/constants/theme';

type ClockProps = { text: string; size?: number; color?: string };

/** "45:00" where each digit rolls up like an odometer when it changes. */
export function RollingClock({ text, size = 84, color = Colors.ink }: ClockProps) {
  const textStyle = [styles.text, { fontSize: size, lineHeight: size, height: size, color }];
  return (
    <View style={styles.row} accessible accessibilityRole="timer" accessibilityLabel={text}>
      {text.split('').map((char, i) =>
        char === ':' ? (
          <View key={`colon-${text.length - i}`} style={{ width: size * 0.28, height: size, alignItems: 'center' }}>
            <Text style={textStyle}>:</Text>
          </View>
        ) : (
          // Keyed by position from the right, so "1:00:00" → "59:59" keeps the seconds in place.
          <Digit key={`digit-${text.length - i}`} value={char} size={size} textStyle={textStyle} />
        ),
      )}
    </View>
  );
}

/**
 * The previous and current digit sit in one column; the column slides up by one
 * digit height, so a digit is always on screen (no blank frame between values).
 */
function Digit({ value, size, textStyle }: { value: string; size: number; textStyle: TextStyle[] }) {
  const [pair, setPair] = useState({ prev: value, cur: value });
  if (pair.cur !== value) setPair({ prev: pair.cur, cur: value });

  const offset = useSharedValue(-size);
  useEffect(() => {
    if (pair.prev === pair.cur) return;
    offset.set(0);
    offset.set(withTiming(-size, { duration: 320, easing: Easing.out(Easing.cubic) }));
  }, [pair, offset, size]);

  const column = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));

  return (
    <View style={{ width: size * 0.6, height: size, overflow: 'hidden', alignItems: 'center' }}>
      <Animated.View style={column}>
        <Text style={textStyle}>{pair.prev}</Text>
        <Text style={textStyle}>{pair.cur}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  text: {
    fontFamily: Fonts.display,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
