import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, View, type NativeEventSubscription } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Colors } from '@/constants/theme';

/** How far the row slides open: the gap the bin sits in. */
const ACTION_WIDTH = 68;

type OpenRow = { close(): void; contains(x: number, y: number): boolean };

// Only one row is open at a time, app-wide.
let openRow: OpenRow | null = null;
let backSubscription: NativeEventSubscription | null = null;

function setOpenRow(row: OpenRow | null) {
  if (openRow && openRow !== row) openRow.close();
  openRow = row;
  backSubscription?.remove();
  backSubscription = row
    ? BackHandler.addEventListener('hardwareBackPress', () => {
        row.close();
        return true;
      })
    : null;
}

/**
 * Call on every touch start of a screen (Screen does): a touch anywhere outside the
 * open row slides it back, the way a tap outside dismisses a menu.
 */
export function closeSwipedRowOutside(pageX: number, pageY: number) {
  if (openRow && !openRow.contains(pageX, pageY)) openRow.close();
}

export function closeSwipedRow() {
  openRow?.close();
}

/**
 * Swipe the row left or right: it slides a little that way and a red bin appears in
 * the gap. Tap the bin to delete; slide back, tap elsewhere or press Back to cancel.
 */
export function SwipeToDelete({ children, onDelete, label }: { children: ReactNode; onDelete(): void; label: string }) {
  const swipeable = useRef<SwipeableMethods>(null);
  const container = useRef<ComponentRef<typeof View>>(null);
  const bounds = useRef({ x: 0, y: 0, width: 0, height: 0 });

  // One stable handle per row; its functions read the refs only when called.
  const [row] = useState<OpenRow>(() => ({
    close: () => swipeable.current?.close(),
    contains: (x, y) => {
      const b = bounds.current;
      return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
    },
  }));

  // A row deleted or unmounted while open must not keep holding the Back button.
  useEffect(
    () => () => {
      if (openRow === row) setOpenRow(null);
    },
    [row],
  );

  const renderAction = (progress: SharedValue<number>) => (
    <BinAction
      progress={progress}
      label={label}
      onPress={() => {
        if (openRow === row) setOpenRow(null);
        // Let the tap's gesture finish before the row (and its handler) goes away.
        setTimeout(onDelete, 60);
      }}
    />
  );

  return (
    <View ref={container} collapsable={false}>
      <ReanimatedSwipeable
        ref={swipeable}
        friction={1.6}
        leftThreshold={ACTION_WIDTH / 2}
        rightThreshold={ACTION_WIDTH / 2}
        overshootLeft={false}
        overshootRight={false}
        renderLeftActions={renderAction}
        renderRightActions={renderAction}
        onSwipeableWillOpen={() => {
          container.current?.measure((_x, _y, width, height, pageX, pageY) => {
            bounds.current = { x: pageX, y: pageY, width, height };
          });
          setOpenRow(row);
        }}
        onSwipeableClose={() => {
          if (openRow === row) setOpenRow(null);
        }}>
        {children}
      </ReanimatedSwipeable>
    </View>
  );
}

function BinAction({ progress, label, onPress }: { progress: SharedValue<number>; label: string; onPress(): void }) {
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.6, 1], 'clamp') }],
  }));
  return (
    <View style={styles.action}>
      <Animated.View style={style}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={10} style={styles.bin}>
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path
              d="M4 7 H20 M10 7 V4.5 H14 V7 M6.5 7 L7.5 20 H16.5 L17.5 7 M10 11 V16 M14 11 V16"
              stroke={Colors.danger}
              strokeWidth={2.2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center' },
  bin: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
