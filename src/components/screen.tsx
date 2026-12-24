import type { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DOCK_SPACE, Dock } from '@/components/dock';
import { closeSwipedRowOutside } from '@/components/swipe-to-delete';
import { Colors, MaxContentWidth, Spacing, TabBarSpace } from '@/constants/theme';
import { useCenteredBottomOffset } from '@/lib/keyboard';

type Props = {
  children: ReactNode;
  /** Leave room for the floating tab bar (tab screens only). */
  withTabBar?: boolean;
  /** Stretch the content to the screen height, so a flex child can take the spare space. */
  fill?: boolean;
  /** A button pinned just above the tab bar (see Dock). */
  dock?: ReactNode;
  /** Drawn over the scroll view, e.g. a toolbar that rides on the keyboard. */
  overlay?: ReactNode;
  /** Height of a bar riding on the keyboard (that toolbar); the focused line is centred above it. */
  keyboardOffset?: number;
};

// The keyboard-aware version does not size itself on web (the whole page scrolls instead),
// and the browser handles the on-screen keyboard there anyway.
const Scroller = (Platform.OS === 'web' ? ScrollView : KeyboardAwareScrollView) as typeof KeyboardAwareScrollView;

export function Screen({ children, withTabBar = true, fill = false, dock, overlay, keyboardOffset = 0 }: Props) {
  const insets = useSafeAreaInsets();
  const bottomOffset = useCenteredBottomOffset(keyboardOffset);
  const typing = useKeyboardState((state) => state.isVisible);
  const restPadding = (withTabBar ? TabBarSpace + DOCK_SPACE : 0) + insets.bottom + Spacing.lg;
  return (
    <View
      style={styles.root}
      // Sees every touch start without taking it, to slide an open swiped row back.
      onStartShouldSetResponderCapture={(e) => {
        closeSwipedRowOutside(e.nativeEvent.pageX, e.nativeEvent.pageY);
        return false;
      }}>
      {/* Scrolls the line being typed to the middle of the space above the keyboard (Android is edge-to-edge). */}
      <Scroller
        style={styles.scroll}
        bottomOffset={bottomOffset}
        contentContainerStyle={{
          flexGrow: fill ? 1 : undefined,
          paddingTop: insets.top + Spacing.lg,
          // While typing, the last lines need room below them to scroll up to the middle.
          paddingBottom: typing && Platform.OS !== 'web' ? Math.max(restPadding, bottomOffset) : restPadding,
        }}
        keyboardShouldPersistTaps="handled">
        <View style={[styles.inner, fill && styles.fill]}>{children}</View>
      </Scroller>
      {/* Content scrolls under a solid strip, never under the clock and battery icons. */}
      <View pointerEvents="none" style={[styles.statusBar, { height: insets.top }]} />
      {/* Above the tab bar (60 high, its own bottom padding under it). */}
      <Dock bottom={withTabBar ? Math.max(insets.bottom, Spacing.md) + 72 : insets.bottom + Spacing.md} timerPill={withTabBar}>
        {dock}
      </Dock>
      {overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  scroll: { flex: 1 },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    gap: Spacing.lg,
  },
  fill: { flex: 1 },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: Colors.bg },
});
