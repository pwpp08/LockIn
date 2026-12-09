import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Colors } from '@/constants/theme';

type Props = {
  checked: boolean;
  onToggle(): void;
  label: string;
  size?: number;
  /** Category colour: the outline, and the fill once ticked. */
  color?: string;
};

/** Rounded square; ticked it turns olive ("done") with a dark check. */
export function CheckBox({ checked, onToggle, label, size = 26, color }: Props) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={10}
      onPress={() => {
        if (!checked) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onToggle();
      }}
      style={({ pressed }) => [
        styles.box,
        { width: size, height: size, borderRadius: size * 0.32 },
        color !== undefined && { borderColor: color },
        checked && styles.checked,
        checked && color !== undefined && { backgroundColor: color, borderColor: color },
        pressed && styles.pressed,
      ]}>
      {checked && (
        <Svg width={size * 0.62} height={size * 0.62} viewBox="0 0 16 16">
          <Path d="M3 8.5 L6.5 12 L13 4.5" stroke={Colors.onAccent} strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 2,
    borderColor: Colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: { backgroundColor: Colors.olive, borderColor: Colors.olive },
  pressed: { transform: [{ scale: 0.9 }] },
});
