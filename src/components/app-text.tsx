import { Text, type TextProps } from 'react-native';

import { Colors, Type, type ColorName, type TypeVariant } from '@/constants/theme';

export type AppTextProps = TextProps & {
  variant?: TypeVariant;
  color?: ColorName;
};

export function AppText({ variant = 'body', color = 'ink', style, ...rest }: AppTextProps) {
  // Big screen titles stay on one line and shrink to fit next to a button instead of breaking a word.
  const fit = variant === 'display' ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : null;
  return <Text {...fit} style={[Type[variant], { color: Colors[color] }, style]} {...rest} />;
}
