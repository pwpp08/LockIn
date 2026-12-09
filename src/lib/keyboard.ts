import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';

/** Half a typical line: the caret's own height, so the line (not its bottom edge) is centred. */
const HALF_LINE = 14;

/**
 * The bottomOffset for a KeyboardAwareScrollView that puts the line being typed in
 * the middle of what's left of the screen above the keyboard (and above `toolbar`,
 * a bar riding on the keyboard), not squeezed against the keyboard's edge.
 */
export function useCenteredBottomOffset(toolbar = 0): number {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardState((state) => state.height);
  // Before the first time the keyboard opens its height is unknown: phones' are about 40% of the screen.
  const [lastKeyboard, setLastKeyboard] = useState(0);
  if (keyboard > 0 && keyboard !== lastKeyboard) setLastKeyboard(keyboard);
  const k = keyboard || lastKeyboard || windowHeight * 0.4;
  const visible = windowHeight - k - toolbar - insets.top;
  return Math.max(toolbar + Spacing.lg, Math.round(toolbar + visible / 2 - HALF_LINE));
}
