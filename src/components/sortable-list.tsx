import * as Haptics from 'expo-haptics';
import { useLayoutEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  measure,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Colors } from '@/constants/theme';

/**
 * A grid elsewhere on the screen that rows can be dropped onto (the calendar's
 * month). `hovered` is the cell under the finger, -1 when none.
 */
export type DropZone = {
  ref: AnimatedRef<View>;
  columns: number;
  rows: SharedValue<number>;
  hovered: SharedValue<number>;
  onDrop(index: number, cell: number): void;
};

type Props<T> = {
  items: T[];
  keyOf(item: T): string;
  /** Called once, when a dragged item is dropped in a new place. */
  onReorder?(next: T[]): void;
  /**
   * Instead of onReorder: the raw move. `shift` is 1 or -1 when the row was also
   * pulled right or left past `shiftLimit` (to make or undo a subtask), else 0.
   */
  onMove?(from: number, to: number, shift: number): void;
  /** How far a row may be pulled sideways; 0 keeps it on its line. */
  shiftLimit?: number;
  dropZone?: DropZone;
  /** Renders one item; place `handle` where the grab handle should be. */
  renderItem(item: T, handle: ReactNode): ReactNode;
  gap: number;
};

const SETTLE_MS = 160;

/**
 * A vertical list whose items move by dragging their grab handle. The dragged item
 * follows the finger and the others slide aside to show where it will land.
 */
export function SortableList<T>({ items, keyOf, onReorder, onMove, shiftLimit = 0, dropZone, renderItem, gap }: Props<T>) {
  const heights = useSharedValue<number[]>(items.map(() => 0));
  const active = useSharedValue(-1);
  const target = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const dragX = useSharedValue(0);

  // A new order (or a new item) has rendered: drop the drag state in the same frame.
  const order = items.map(keyOf).join('|');
  useLayoutEffect(() => {
    active.set(-1);
    target.set(-1);
    dragY.set(0);
    dragX.set(0);
    heights.set((h) => {
      'worklet';
      return order.split('|').map((_, i) => h[i] ?? 0);
    });
  }, [order, active, target, dragY, dragX, heights]);

  const reset = () => {
    active.set(-1);
    target.set(-1);
    dragY.set(0);
    dragX.set(0);
  };

  const drop = (from: number, to: number, shift: number) => {
    if ((from === to && shift === 0) || from < 0) {
      reset();
      return;
    }
    if (onMove) {
      onMove(from, to, shift);
      // A move that leaves the order as it was re-renders nothing that would clear the drag.
      setTimeout(reset, 60);
      return;
    }
    if (from === to) {
      reset();
      return;
    }
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onReorder?.(next);
  };

  const dropOnZone = (from: number, cell: number) => {
    reset();
    dropZone?.onDrop(from, cell);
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
          dragX={dragX}
          shiftLimit={shiftLimit}
          dropZone={dropZone}
          onDrop={drop}
          onDropZone={dropOnZone}>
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
  dragX,
  shiftLimit,
  dropZone,
  onDrop,
  onDropZone,
  children,
}: {
  index: number;
  gap: number;
  heights: SharedValue<number[]>;
  active: SharedValue<number>;
  target: SharedValue<number>;
  dragY: SharedValue<number>;
  dragX: SharedValue<number>;
  shiftLimit: number;
  dropZone?: DropZone;
  onDrop(from: number, to: number, shift: number): void;
  onDropZone(from: number, cell: number): void;
  children(handle: ReactNode): ReactNode;
}) {
  const zoneRef = dropZone?.ref;
  const zoneHovered = dropZone?.hovered;
  const zoneRows = dropZone?.rows;
  const zoneColumns = dropZone?.columns ?? 0;

  const pan = usePanGesture({
    minDistance: 1,
    hitSlop: 10,
    onActivate: () => {
      'worklet';
      active.set(index);
      target.set(index);
      dragY.set(0);
      dragX.set(0);
      scheduleOnRN(Haptics.selectionAsync);
    },
    onUpdate: (e) => {
      'worklet';
      dragY.set(e.translationY);
      if (shiftLimit > 0) dragX.set(Math.max(-shiftLimit, Math.min(shiftLimit, e.translationX)));

      // Over the drop zone: the list keeps its order and the cell lights up.
      if (zoneRef && zoneHovered && zoneRows) {
        const m = measure(zoneRef);
        let cell = -1;
        if (m && e.absoluteX >= m.pageX && e.absoluteX < m.pageX + m.width && e.absoluteY >= m.pageY && e.absoluteY < m.pageY + m.height) {
          const col = Math.floor(((e.absoluteX - m.pageX) / m.width) * zoneColumns);
          const row = Math.floor(((e.absoluteY - m.pageY) / m.height) * zoneRows.get());
          cell = row * zoneColumns + col;
        }
        if (cell !== zoneHovered.get()) {
          zoneHovered.set(cell);
          if (cell >= 0) scheduleOnRN(Haptics.selectionAsync);
        }
        if (cell >= 0) {
          target.set(index);
          return;
        }
      }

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
      if (zoneHovered && zoneHovered.get() >= 0) {
        const cell = zoneHovered.get();
        zoneHovered.set(-1);
        scheduleOnRN(onDropZone, index, cell);
        return;
      }
      const h = heights.get();
      const to = target.get();
      const x = dragX.get();
      const shift = shiftLimit > 0 && Math.abs(x) > shiftLimit * 0.55 ? (x > 0 ? 1 : -1) : 0;
      dragX.set(withTiming(0, { duration: SETTLE_MS }));
      // Glide into the slot, then hand the new order to React.
      let offset = 0;
      if (to > index) for (let j = index + 1; j <= to; j++) offset += h[j] + gap;
      else for (let j = to; j < index; j++) offset -= h[j] + gap;
      dragY.set(
        withTiming(offset, { duration: SETTLE_MS }, () => {
          scheduleOnRN(onDrop, index, to, shift);
        }),
      );
    },
  });

  const style = useAnimatedStyle(() => {
    const a = active.get();
    if (a === index) {
      return {
        transform: [{ translateX: dragX.get() }, { translateY: dragY.get() }, { scale: 1.02 }],
        zIndex: 10,
        opacity: 0.96,
      };
    }
    let shift = 0;
    const t = target.get();
    if (a >= 0) {
      const size = heights.get()[a] + gap;
      if (a < index && index <= t) shift = -size;
      else if (t <= index && index < a) shift = size;
    }
    return {
      transform: [{ translateX: 0 }, { translateY: withTiming(shift, { duration: SETTLE_MS }) }, { scale: 1 }],
      zIndex: 0,
      opacity: 1,
    };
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
