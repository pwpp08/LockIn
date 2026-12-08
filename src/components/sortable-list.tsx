import * as Haptics from 'expo-haptics';
import { useLayoutEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors } from '@/constants/theme';

type Props<T> = {
  items: T[];
  keyOf(item: T): string;
  /** Called once, when a dragged item is dropped in a new place. */
  onReorder(next: T[]): void;
  /** Renders one item; place `handle` where the grab handle should be. */
  renderItem(item: T, handle: ReactNode): ReactNode;
  gap: number;
};

const SETTLE_MS = 160;

/**
 * A vertical list whose items move by dragging their grab handle. The dragged item
 * follows the finger and the others slide aside to show where it will land.
 */
export function SortableList<T>({ items, keyOf, onReorder, renderItem, gap }: Props<T>) {
  const heights = useSharedValue<number[]>(items.map(() => 0));
  const active = useSharedValue(-1);
  const target = useSharedValue(-1);
  const dragY = useSharedValue(0);

  // A new order (or a new item) has rendered: drop the drag state in the same frame.
  const order = items.map(keyOf).join('|');
  useLayoutEffect(() => {
    active.set(-1);
    target.set(-1);
    dragY.set(0);
    heights.set((h) => {
      'worklet';
      return order.split('|').map((_, i) => h[i] ?? 0);
    });
  }, [order, active, target, dragY, heights]);

  const drop = (from: number, to: number) => {
    if (from === to || from < 0) {
      active.set(-1);
      dragY.set(0);
      return;
    }
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onReorder(next);
  };

  return (
    <View style={{ gap }}>
      {items.map((item, index) => (
        <SortableItem
          key={keyOf(item)}
          index={index}
          gap={gap}
          heights={heights}
          active={active}
          target={target}
          dragY={dragY}
          onDrop={drop}>
          {(handle) => renderItem(item, handle)}
        </SortableItem>
      ))}
    </View>
  );
}

function SortableItem({
  index,
  gap,
  heights,
  active,
  target,
  dragY,
  onDrop,
  children,
}: {
  index: number;
  gap: number;
  heights: SharedValue<number[]>;
  active: SharedValue<number>;
  target: SharedValue<number>;
  dragY: SharedValue<number>;
  onDrop(from: number, to: number): void;
  children(handle: ReactNode): ReactNode;
}) {
  const pan = usePanGesture({
    minDistance: 1,
    hitSlop: 10,
    onActivate: () => {
      'worklet';
      active.set(index);
      target.set(index);
      dragY.set(0);
      scheduleOnRN(Haptics.selectionAsync);
    },
    onUpdate: (e) => {
      'worklet';
      dragY.set(e.translationY);
      const h = heights.get();
      let top = 0;
      const tops = h.map((height) => {
        const t = top;
        top += height + gap;
        return t;
      });
      const center = tops[index] + h[index] / 2 + e.translationY;
      let to = 0;
      for (let j = 0; j < h.length; j++) {
        if (j !== index && tops[j] + h[j] / 2 < center) to++;
      }
      if (to !== target.get()) {
        target.set(to);
        scheduleOnRN(Haptics.selectionAsync);
      }
    },
    onDeactivate: () => {
      'worklet';
      const h = heights.get();
      const to = target.get();
      // Glide into the slot, then hand the new order to React.
      let offset = 0;
      if (to > index) for (let j = index + 1; j <= to; j++) offset += h[j] + gap;
      else for (let j = to; j < index; j++) offset -= h[j] + gap;
      dragY.set(
        withTiming(offset, { duration: SETTLE_MS }, () => {
          scheduleOnRN(onDrop, index, to);
        }),
      );
    },
  });

  const style = useAnimatedStyle(() => {
    const a = active.get();
    if (a === index) {
      return { transform: [{ translateY: dragY.get() }, { scale: 1.02 }], zIndex: 10, opacity: 0.96 };
    }
    let shift = 0;
    const t = target.get();
    if (a >= 0) {
      const size = heights.get()[a] + gap;
      if (a < index && index <= t) shift = -size;
      else if (t <= index && index < a) shift = size;
    }
    return { transform: [{ translateY: withTiming(shift, { duration: SETTLE_MS }) }, { scale: 1 }], zIndex: 0, opacity: 1 };
  });

  const handle = (
    <GestureDetector gesture={pan} touchAction="none">
      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Áthelyezés: húzd fel vagy le"
        // The handle keeps its touch: a card it sits on must not open when you grab it.
        onStartShouldSetResponder={() => true}
        style={styles.handle}>
        <Svg width={14} height={22} viewBox="0 0 14 22">
          {[4, 11, 18].map((y) => [4, 10].map((x) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={1.8} fill={Colors.inkMuted} />))}
        </Svg>
      </View>
    </GestureDetector>
  );

  return (
    <Animated.View
      style={style}
      onLayout={(e) => {
        const height = e.nativeEvent.layout.height;
        heights.set((h) => {
          'worklet';
          const next = [...h];
          next[index] = height;
          return next;
        });
      }}>
      {children(handle)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  handle: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
