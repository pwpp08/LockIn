import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';

type Kind = 'primary' | 'dark' | 'outline';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  kind?: Kind;
  style?: StyleProp<ViewStyle>;
};

export function PillButton({ label, kind = 'primary', style, disabled, ...rest }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        styles[kind],
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
      {...rest}>
      <AppText variant="bodyStrong" color={kind === 'outline' ? 'ink' : 'onAccent'}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: Colors.blue },
  dark: { backgroundColor: Colors.ink },
  outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: Colors.inkMuted },
  pressed: { transform: [{ scale: 0.97 }] },
  disabled: { opacity: 0.45 },
});
