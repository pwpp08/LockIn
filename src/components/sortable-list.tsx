import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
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

const SETTLE = { duration: 180, easing: Easing.out(Easing.cubic) };

/** Shared drag state of one list, read and written on the UI thread. */
type DragState = {
  /** Item keys in their rendered order; worklets find an item's place here, never in a stale closure. */
  keys: SharedValue<string[]>;
  /** Measured height of each item, by key, so heights follow their item when the order changes. */
  sizes: SharedValue<Record<string, number>>;
  /** Index of the dragged item, -1 when none. */
  active: SharedValue<number>;
  /** Index the dragged item would land on. */
  target: SharedValue<number>;
  dragY: SharedValue<number>;
  dragX: SharedValue<number>;
  /** True from the moment a drag starts until its result has rendered: no second drag meanwhile. */
  busy: SharedValue<boolean>;
};

/**
 * A vertical list whose items move by dragging their grab handle. The dragged item
 * follows the finger and the others slide aside to show where it will land.
 */
export function SortableList<T>({ items, keyOf, onReorder, onMove, shiftLimit = 0, dropZone, renderItem, gap }: Props<T>) {
  const order = JSON.stringify(items.map(keyOf));
  const keyList = useMemo(() => JSON.parse(order) as string[], [order]);

  const state: DragState = {
    keys: useSharedValue<string[]>(keyList),
    sizes: useSharedValue<Record<string, number>>({}),
    active: useSharedValue(-1),
    target: useSharedValue(-1),
    dragY: useSharedValue(0),
    dragX: useSharedValue(0),
    busy: useSharedValue(false),
  };
  const { keys, active, target, dragY, dragX, busy } = state;

  // The gesture worklets can outlive a render; they call through this to reach the latest props.
  const latest = useRef({ items, onReorder, onMove, dropZone });
  useLayoutEffect(() => {
    latest.current = { items, onReorder, onMove, dropZone };
  });

  // A new order (or a new item) has rendered: drop the drag state in the same frame,
  // without animating, so nothing slides back from where it was shown a moment ago.
  useLayoutEffect(() => {
    keys.set(keyList);
    active.set(-1);
    target.set(-1);
    dragY.set(0);
    dragX.set(0);
    busy.set(false);
  }, [keyList, keys, active, target, dragY, dragX, busy]);

  const reset = () => {
    active.set(-1);
    target.set(-1);
    dragY.set(0);
    dragX.set(0);
    busy.set(false);
  };

  const drop = (from: number, to: number, shift: number) => {
    const { items: current, onReorder: reorder, onMove: move } = latest.current;
    if (from < 0 || from >= current.length || (from === to && shift === 0)) {
      reset();
      return;
    }
    if (move) {
      move(from, to, shift);
      // A move that leaves the order as it was re-renders nothing that would clear the drag.
      requestAnimationFrame(reset);
      return;
    }
    if (from === to) {
      reset();
      return;
    }
    const next = [...current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    reorder?.(next);
    // In case the new order does not come back (the owner ignored it), let go anyway.
    setTimeout(() => {
      if (busy.get()) reset();
    }, 300);
  };

  const dropOnZone = (from: number, cell: number) => {
    reset();
    latest.current.dropZone?.onDrop(from, cell);
  };

  return (
    <View style={{ gap }}>
      {items.map((item) => {
        const key = keyOf(item);
        return (
          <SortableItem
            key={key}
            itemKey={key}
            gap={gap}
            state={state}
            shiftLimit={shiftLimit}
            dropZone={dropZone}
            onDrop={drop}
            onDropZone={dropOnZone}>
            {(handle) => renderItem(item, handle)}
          </SortableItem>
        );
      })}
    </View>
  );
}

function SortableItem({
  itemKey,
  gap,
  state,
  shiftLimit,
  dropZone,
  onDrop,
  onDropZone,
  children,
}: {
  itemKey: string;
  gap: number;
  state: DragState;
  shiftLimit: number;
  dropZone?: DropZone;
  onDrop(from: number, to: number, shift: number): void;
  onDropZone(from: number, cell: number): void;
  children(handle: ReactNode): ReactNode;
}) {
  const { keys, sizes, active, target, dragY, dragX, busy } = state;
  const zoneRef = dropZone?.ref;
  const zoneHovered = dropZone?.hovered;
  const zoneRows = dropZone?.rows;
  const zoneColumns = dropZone?.columns ?? 0;
  // Whether the drag in progress is this item's (a touch during another drag is ignored).
  const owns = useSharedValue(false);

  const pan = usePanGesture({
    minDistance: 1,
    hitSlop: 10,
    onActivate: () => {
      'worklet';
      if (busy.get()) {
        owns.set(false);
        return;
      }
      const index = keys.get().indexOf(itemKey);
      if (index < 0) return;
      owns.set(true);
      busy.set(true);
      active.set(index);
      target.set(index);
      dragY.set(0);
      dragX.set(0);
      scheduleOnRN(Haptics.selectionAsync);
    },
    onUpdate: (e) => {
      'worklet';
      if (!owns.get()) return;
      const index = active.get();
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

      const s = sizes.get();
      const h = keys.get().map((k) => s[k] ?? 0);
      let top = 0;
      const tops = h.map((height) => {
        const t = top;
        top += height + gap;
        return t;
      });
      // The slot is decided by the dragged row's middle crossing the middle of a neighbour.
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
      if (!owns.get()) return;
      owns.set(false);
      const index = active.get();
      if (zoneHovered && zoneHovered.get() >= 0) {
        const cell = zoneHovered.get();
        zoneHovered.set(-1);
        scheduleOnRN(onDropZone, index, cell);
        return;
      }
      const s = sizes.get();
      const h = keys.get().map((k) => s[k] ?? 0);
      const to = target.get();
      const x = dragX.get();
      const shift = shiftLimit > 0 && Math.abs(x) > shiftLimit * 0.55 ? (x > 0 ? 1 : -1) : 0;
      dragX.set(withTiming(0, SETTLE));
      // Glide into the slot, then hand the new order to React.
      let offset = 0;
      if (to > index) for (let j = index + 1; j <= to; j++) offset += h[j] + gap;
      else for (let j = to; j < index; j++) offset -= h[j] + gap;
      dragY.set(
        withTiming(offset, SETTLE, () => {
          scheduleOnRN(onDrop, index, to, shift);
        }),
      );
    },
  });

  const style = useAnimatedStyle(() => {
    const a = active.get();
    const index = keys.get().indexOf(itemKey);
    if (a >= 0 && a === index) {
      return {
        transform: [{ translateX: dragX.get() }, { translateY: dragY.get() }, { scale: 1.02 }],
        zIndex: 10,
        opacity: 0.96,
      };
    }
    // No drag: sit exactly in place. Animating here would make rows slide back from
    // where they were shown before the new order rendered.
    if (a < 0) {
      return { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }], zIndex: 0, opacity: 1 };
    }
    let shift = 0;
    const t = target.get();
    const size = (sizes.get()[keys.get()[a]] ?? 0) + gap;
    if (a < index && index <= t) shift = -size;
    else if (t <= index && index < a) shift = size;
    return {
      transform: [{ translateX: 0 }, { translateY: withTiming(shift, SETTLE) }, { scale: 1 }],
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
        sizes.set((s) => {
          'worklet';
          if (s[itemKey] === height) return s;
          return { ...s, [itemKey]: height };
        });
      }}>
      {children(handle)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  handle: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
