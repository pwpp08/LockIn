import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextStyle } from 'react-native';
import { KeyboardStickyView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { CheckBox } from '@/components/check-box';
import { SortableList } from '@/components/sortable-list';
import { SwipeToDelete } from '@/components/swipe-to-delete';
import { Colors, MaxContentWidth, Radius, Spacing, TabBarSpace, Type } from '@/constants/theme';
import { DayPickerSheet } from '@/features/calendar/day-picker';

import { PALETTE, colorKey, colorOf, useCategoryNames } from './categories';
import {
  IMPORTANCE_LABEL,
  canIndent,
  formatTimeRange,
  groupRange,
  hasContent,
  indentOf,
  moveGroup,
  newBlock,
  normalizeIndents,
  sortByImportance,
  toggleDone,
  type Block,
  type BlockType,
  type Importance,
  type NoteImage,
} from './model';
import { NotesStore } from './store';
import { offerUndo } from '@/lib/undo';

/** Room the toolbar takes above the keyboard; scroll views keep the focused line clear of it. */
export const TOOLBAR_SPACE = 104;

const BLUR_GRACE_MS = 250;
/** A browser textarea doesn't grow with its text on its own: long lines were cut off. */
export const WEB_GROW = Platform.OS === 'web' ? ({ fieldSizing: 'content' } as unknown as TextStyle) : null;
/** How far a subtask is pulled in, and how far the handle must be dragged to do it. */
const INDENT = 28;

type Input = ComponentRef<typeof TextInput>;

type Options = {
  blocks: Block[];
  /** Reads the stored lines at the moment of an edit (events can arrive before a re-render). */
  read(): Block[];
  write(next: Block[]): void;
  /** Show tasks important-first inside each list; only the view changes (and lines can't be dragged). */
  sorted: boolean;
  /** An empty line left behind is removed: 'tasks' only (notes keep blank text lines as spacing), or 'all'. */
  prune: 'tasks' | 'all';
  /** The colour behind the lines, so a swiped line uncovers its bin cleanly. */
  background: string;
  /** Where the lines live, for "Áthelyezés" (moving a task to another day). */
  noteId(): string | undefined;
  /** The page's own day, highlighted in the day picker; null for a free note. */
  day: string | null;
};

/**
 * Lines of text and tickable tasks (with subtasks), mixed in any order, like a notes
 * app's checklist. Every line has a grab handle: drag it up or down to reorder, pull
 * a task right to make it a subtask (left to undo). Swipe a line sideways to delete.
 * Returns the rendered lines and the overlay (formatting toolbar and day picker),
 * which the screen places outside its scroll view so it can ride on the keyboard.
 */
export function useBlockEditor({ blocks, read, write, sorted, prune, background, noteId, day }: Options) {
  const inputs = useRef(new Map<string, Input>());
  const pendingFocus = useRef<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  /** The line holding the cursor right now (state lags a render behind). */
  const focusedRef = useRef<string | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  /** The picture opened full screen. */
  const [viewing, setViewing] = useState<NoteImage | null>(null);
  /** The line the cursor was last in, so a picture lands below it. */
  const lastFocused = useRef<string | null>(null);
  const keyboardVisible = useKeyboardState((state) => state.isVisible);

  // Focus a line created by Enter or "+" once it has rendered.
  useEffect(() => {
    if (pendingFocus.current) {
      inputs.current.get(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  });

  const update = (id: string, change: Partial<Block>) => write(read().map((b) => (b.id === id ? { ...b, ...change } : b)));

  const onSubmit = (id: string) => {
    const all = read();
    const i = all.findIndex((b) => b.id === id);
    const block = all[i];
    if (!block) return;
    if (block.type === 'task' && block.text.trim() === '') {
      // Enter on an empty subtask steps back out; on an empty task it ends the list.
      update(id, indentOf(block) > 0 ? { indent: 0 } : { type: 'text' });
      return;
    }
    const next =
      block.type === 'task'
        ? newBlock('task', { importance: block.importance, indent: indentOf(block), color: block.color ?? null })
        : newBlock('text');
    write([...all.slice(0, i + 1), next, ...all.slice(i + 1)]);
    pendingFocus.current = next.id;
  };

  const onBackspaceEmpty = (id: string) => {
    const all = read();
    const i = all.findIndex((b) => b.id === id);
    const block = all[i];
    if (!block) return;
    if (indentOf(block) > 0) {
      update(id, { indent: 0 });
      return;
    }
    if (block.type !== 'text') {
      update(id, { type: 'text' });
      return;
    }
    const target = all[i - 1] ?? all[i + 1];
    if (!target) return;
    write(all.filter((b) => b.id !== id));
    pendingFocus.current = target.id;
  };

  /** Deletes one line; a task's subtasks stay, as tasks of their own. */
  const remove = (id: string) => {
    const all = read();
    const i = all.findIndex((b) => b.id === id);
    if (i < 0) return;
    const [start, end] = groupRange(all, i);
    const next = all.map((b, j) => (j > start && j < end ? { ...b, indent: 0 } : b));
    write(normalizeIndents(next.filter((b) => b.id !== id)));

    const block = all[i];
    if (!hasContent(block)) return;
    const subtasks = new Set(all.slice(start + 1, end).map((b) => b.id));
    offerUndo(block.type === 'image' ? 'Kép törölve' : block.type === 'task' ? 'Feladat törölve' : 'Sor törölve', () => {
      // Put back into the page as it is now, so whatever was typed since stays.
      const now = read();
      if (now.some((b) => b.id === id)) return;
      const restored = [...now];
      restored.splice(Math.min(i, restored.length), 0, block);
      write(normalizeIndents(restored.map((b) => (subtasks.has(b.id) ? { ...b, indent: 1 } : b))));
    });
  };

  const onMove = (from: number, to: number, shift: number) => {
    let all = read();
    const moved = all[from];
    if (!moved) return;
    if (from !== to) all = moveGroup(all, from, to);
    if (shift !== 0) {
      const i = all.findIndex((b) => b.id === moved.id);
      if (shift > 0 && canIndent(all, i)) all = all.map((b, j) => (j === i ? { ...b, indent: 1 } : b));
      if (shift < 0 && indentOf(all[i]) > 0) all = all.map((b, j) => (j === i ? { ...b, indent: 0 } : b));
      all = normalizeIndents(all);
    }
    write(all);
  };

  const onFocus = (id: string) => {
    focusedRef.current = id;
    lastFocused.current = id;
    setFocusedId(id);
  };

  // Leaving a line is judged a moment later: tapping a toolbar chip can take the focus
  // for an instant (in a browser it always does), and the chip puts it back.
  const onBlur = (id: string) => {
    if (focusedRef.current === id) focusedRef.current = null;
    setTimeout(() => {
      if (focusedRef.current === id) return;
      if (focusedRef.current === null) setFocusedId(null);
      pruneIfEmpty(id);
    }, BLUR_GRACE_MS);
  };

  const pruneIfEmpty = (id: string) => {
    const all = read();
    const block = all.find((b) => b.id === id);
    if (!block || block.type === 'image' || block.text.trim() !== '') return;
    if (prune === 'tasks' && block.type !== 'task') return;
    if (prune === 'tasks' && all.length === 1) {
      update(id, { type: 'text', indent: 0 });
      return;
    }
    write(normalizeIndents(all.filter((b) => b.id !== id)));
  };

  /** A toolbar change to the focused line, keeping the cursor in it. */
  const restyle = (id: string, change: Partial<Block>) => {
    update(id, change);
    inputs.current.get(id)?.focus();
  };

  /** Adds a line at the end (or reuses an empty last one) and puts the cursor in it. */
  const append = (type: BlockType) => {
    const all = read();
    const last = all.at(-1);
    if (last && last.type !== 'image' && last.text.trim() === '') {
      if (last.type !== type) update(last.id, { type, indent: 0 });
      inputs.current.get(last.id)?.focus();
      return;
    }
    const next = newBlock(
      type,
      type === 'task' && last?.type === 'task' ? { importance: last.importance, color: last.color ?? null } : undefined,
    );
    write([...all, next]);
    pendingFocus.current = next.id;
  };

  /**
   * Puts a picture below the line the cursor was last in (at the end if none), and
   * an empty text line after it so writing can go on under the picture.
   */
  const insertImage = (image: NoteImage) => {
    const all = read();
    const after = all.findIndex((b) => b.id === lastFocused.current);
    let at = after < 0 ? all.length : groupRange(all, after)[1];
    // An empty line at the spot is taken over instead of being left above the picture.
    const blank = all[at - 1];
    const reuse = blank !== undefined && blank.type === 'text' && blank.text.trim() === '' && at === all.length;
    if (reuse) at -= 1;
    const picture = newBlock('image', { image });
    const next = [...all.slice(0, at), picture];
    const rest = all.slice(reuse ? at + 1 : at);
    const tail = rest[0]?.type === 'text' && rest[0].text.trim() === '' ? [] : [newBlock('text')];
    write([...next, ...tail, ...rest]);
    lastFocused.current = (tail[0] ?? rest[0] ?? picture).id;
  };

  const shown = sorted ? sortByImportance(blocks) : blocks;
  const focused = blocks.find((b) => b.id === focusedId) ?? null;

  const renderRow = (block: Block, handle: ReactNode) =>
    block.type === 'image' ? (
      <SwipeToDelete label="Kép törlése" onDelete={() => remove(block.id)}>
        <ImageRow
          image={block.image}
          handle={sorted ? <View style={styles.handleSpace} /> : handle}
          background={background}
          onOpen={() => block.image && setViewing(block.image)}
        />
      </SwipeToDelete>
    ) : (
      <SwipeToDelete label={block.type === 'task' ? 'Feladat törlése' : 'Sor törlése'} onDelete={() => remove(block.id)}>
        <BlockRow
          block={block}
          handle={sorted ? <View style={styles.handleSpace} /> : handle}
          background={background}
          focused={block.id === focusedId}
          setInput={(el) => {
            if (el) inputs.current.set(block.id, el);
            else inputs.current.delete(block.id);
          }}
          onChangeText={(text) => update(block.id, { text })}
          onToggle={() => write(toggleDone(read(), block.id))}
          onSubmit={() => onSubmit(block.id)}
          onBackspaceEmpty={() => onBackspaceEmpty(block.id)}
          onFocus={() => onFocus(block.id)}
          onBlur={() => onBlur(block.id)}
          onRemove={() => remove(block.id)}
        />
      </SwipeToDelete>
    );

  const list = (
    <View style={styles.blocks}>
      <SortableList items={shown} keyOf={(b) => b.id} gap={2} shiftLimit={INDENT * 1.6} onMove={onMove} renderItem={renderRow} />
    </View>
  );

  const canMove = noteId() !== undefined;
  const picking = pickFor !== null;

  const overlay = (
    <>
      {focused && (Platform.OS === 'web' || keyboardVisible) && (
        <ToolbarDock>
          <Toolbar
            block={focused}
            onTask={() => restyle(focused.id, { type: 'task' })}
            onImportance={(importance) => restyle(focused.id, { importance })}
            onColor={(color) => restyle(focused.id, { color })}
            onMove={
              canMove && focused.type === 'task' && focused.text.trim() !== ''
                ? () => {
                    setPickFor(focused.id);
                    Keyboard.dismiss();
                  }
                : null
            }
          />
        </ToolbarDock>
      )}
      {picking && (
        <DayPickerSheet
          visible
          title="Áthelyezés másik napra"
          current={day}
          onClose={() => setPickFor(null)}
          onPick={(target) => {
            const id = noteId();
            if (id && pickFor) NotesStore.moveGroupToDay(id, pickFor, target);
            setPickFor(null);
          }}
        />
      )}
      {viewing && <ImageViewer image={viewing} onClose={() => setViewing(null)} />}
    </>
  );

  return { list, overlay, append, insertImage, editing: focused !== null };
}

function ToolbarDock({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // On the computer there's no on-screen keyboard: the toolbar sits just above the tab bar.
  if (Platform.OS === 'web') {
    return (
      <View style={styles.webDock}>
        <View style={[styles.toolbar, styles.webToolbar]}>{children}</View>
      </View>
    );
  }
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} style={styles.sticky}>
      <View style={[styles.toolbar, { paddingBottom: insets.bottom + Spacing.sm }]}>{children}</View>
    </KeyboardStickyView>
  );
}

/** A picture line: as wide as the text, at its own proportions (very tall ones are cropped). Tap opens it. */
function ImageRow({
  image,
  handle,
  background,
  onOpen,
}: {
  image: NoteImage | undefined;
  handle: ReactNode;
  background: string;
  onOpen(): void;
}) {
  const ratio = image && image.height > 0 ? Math.max(image.width / image.height, 0.75) : 4 / 3;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <View style={[styles.blockRow, styles.imageRow, { backgroundColor: background }]}>
      <View style={[styles.handleWrap, styles.imageHandle]}>{handle}</View>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Kép megnyitása" onPress={onOpen} style={styles.imageWrap}>
        {image && failed !== image.uri ? (
          <Image
            source={{ uri: image.uri }}
            style={[styles.image, { aspectRatio: ratio }]}
            contentFit="cover"
            transition={150}
            onError={() => setFailed(image.uri)}
          />
        ) : (
          <View style={[styles.image, styles.imageMissing, { aspectRatio: ratio }]}>
            <AppText variant="small" color="inkMuted">
              {image ? 'Ez a kép a másik eszközön van' : 'A kép nem található'}
            </AppText>
          </View>
        )}
      </Pressable>
    </View>
  );
}

/** The whole picture over everything; a tap or Back closes it. */
function ImageViewer({ image, onClose }: { image: NoteImage; onClose(): void }) {
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Bezárás" onPress={onClose} style={styles.viewer}>
        <Image source={{ uri: image.uri }} style={styles.viewerImage} contentFit="contain" />
      </Pressable>
    </Modal>
  );
}

function BlockRow({
  block,
  handle,
  background,
  focused,
  setInput,
  onChangeText,
  onToggle,
  onSubmit,
  onBackspaceEmpty,
  onFocus,
  onBlur,
  onRemove,
}: {
  block: Block;
  handle: ReactNode;
  background: string;
  focused: boolean;
  setInput(el: Input | null): void;
  onChangeText(text: string): void;
  onToggle(): void;
  onSubmit(): void;
  onBackspaceEmpty(): void;
  onFocus(): void;
  onBlur(): void;
  onRemove(): void;
}) {
  const isTask = block.type === 'task';
  const textStyle = textStyleFor(block);
  const tint = colorOf(block.color);
  return (
    <View
      style={[
        styles.blockRow,
        { backgroundColor: background, paddingLeft: indentOf(block) * INDENT },
        block.type === 'heading' && styles.headingRow,
      ]}>
      <View style={[styles.handleWrap, { height: Math.max(textStyle.lineHeight, 32) }]}>{handle}</View>
      {isTask && (
        <View style={[styles.checkWrap, { height: Math.max(textStyle.lineHeight, 32) }]}>
          <CheckBox
            checked={block.done}
            onToggle={onToggle}
            label={block.text || 'Feladat'}
            size={block.importance === 'low' || indentOf(block) > 0 ? 22 : 26}
            color={tint ?? undefined}
          />
        </View>
      )}
      <View style={styles.flex}>
        <TextInput
          ref={setInput}
          value={block.text}
          onChangeText={onChangeText}
          placeholder={isTask ? 'Feladat' : block.type === 'heading' ? 'Alcím' : 'Írj valamit…'}
          placeholderTextColor={Colors.inkMuted}
          multiline
          submitBehavior={block.type === 'text' ? 'newline' : 'submit'}
          onSubmitEditing={onSubmit}
          onKeyPress={(e) => {
            if (e.nativeEvent.key === 'Backspace' && block.text === '') onBackspaceEmpty();
            // The browser doesn't honour submitBehavior on a multiline field: Enter would add a line break.
            if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter' && block.type !== 'text') {
              e.preventDefault();
              onSubmit();
            }
          }}
          onFocus={onFocus}
          onBlur={onBlur}
          style={[textStyle, styles.input, WEB_GROW, { minHeight: Math.max(textStyle.lineHeight, 32) }, isTask && block.done && styles.done]}
        />
        {isTask && typeof block.start === 'number' && !focused && (
          <AppText variant="small" color="inkMuted" style={styles.time}>
            {formatTimeRange(block)}
          </AppText>
        )}
      </View>
      {focused && (
        <Pressable accessibilityRole="button" accessibilityLabel="Sor törlése" onPress={onRemove} hitSlop={6} style={styles.remove}>
          <Svg width={14} height={14} viewBox="0 0 14 14">
            <Path d="M2 2 L12 12 M12 2 L2 12" stroke={Colors.inkMuted} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </Pressable>
      )}
    </View>
  );
}

export function textStyleFor(block: Pick<Block, 'type' | 'importance'>): TextStyle & { lineHeight: number } {
  if (block.type === 'heading') return Type.heading;
  if (block.type === 'text') return Type.body;
  return block.importance === 'high' ? Type.taskHigh : block.importance === 'low' ? Type.taskLow : Type.taskNormal;
}

const IMPORTANCES: Importance[] = ['high', 'normal', 'low'];

function Toolbar({
  block,
  onTask,
  onImportance,
  onColor,
  onMove,
}: {
  block: Block;
  onTask(): void;
  onImportance(importance: Importance): void;
  onColor(color: string | null): void;
  onMove: (() => void) | null;
}) {
  const names = useCategoryNames();
  const done = (
    <Pressable accessibilityRole="button" onPress={() => Keyboard.dismiss()} hitSlop={8} style={styles.doneButton}>
      <AppText variant="small">Kész</AppText>
    </Pressable>
  );

  if (block.type !== 'task') {
    return (
      <View style={styles.toolRow}>
        <Chip label="☐ Pipálható legyen" active={false} onPress={onTask} />
        <View style={styles.flex} />
        {done}
      </View>
    );
  }

  return (
    <>
      <View style={styles.toolRow}>
        {IMPORTANCES.map((importance) => (
          <Chip
            key={importance}
            label={IMPORTANCE_LABEL[importance]}
            active={block.importance === importance}
            onPress={() => onImportance(importance)}
          />
        ))}
        <View style={styles.flex} />
        {onMove && (
          <Pressable accessibilityRole="button" accessibilityLabel="Áthelyezés másik napra" onPress={onMove} hitSlop={6} style={styles.iconChip}>
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Path
                d="M3 5 H17 V17 H3 Z M3 8.5 H17 M7 3 V6 M13 3 V6 M8 13 H13 M11 11 L13 13 L11 15"
                stroke={Colors.ink}
                strokeWidth={1.7}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Pressable>
        )}
        {done}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={styles.toolRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Nincs szín"
          accessibilityState={{ selected: !block.color }}
          onPress={() => onColor(null)}
          style={[styles.swatchRing, !block.color && styles.swatchRingActive]}>
          <Svg width={22} height={22} viewBox="0 0 22 22">
            <Path d="M11 2 A9 9 0 1 1 10.99 2 Z M4.6 17.4 L17.4 4.6" stroke={Colors.inkMuted} strokeWidth={1.8} fill="none" />
          </Svg>
        </Pressable>
        {PALETTE.map((p) => {
          const active = colorKey(block.color) === p.key;
          const name = names[p.key]?.trim();
          return (
            <Pressable
              key={p.key}
              accessibilityRole="button"
              accessibilityLabel={name || 'Szín'}
              accessibilityState={{ selected: active }}
              onPress={() => onColor(p.key)}
              style={[name ? styles.namedSwatch : styles.swatchRing, active && styles.swatchRingActive]}>
              <View style={[styles.swatch, { backgroundColor: p.color }]} />
              {name ? (
                <AppText variant="small" numberOfLines={1}>
                  {name}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </>
  );
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}>
      <AppText variant="small" color={active ? 'onAccent' : 'ink'}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  blocks: { marginLeft: -Spacing.sm - 2 },
  blockRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs + 2, paddingVertical: 2 },
  headingRow: { marginTop: Spacing.sm },
  handleWrap: { justifyContent: 'center' },
  handleSpace: { width: 32 },
  imageRow: { paddingVertical: Spacing.xs },
  imageHandle: { height: 48 },
  imageWrap: { flex: 1, marginRight: Spacing.sm },
  image: { width: '100%', borderRadius: Radius.card, backgroundColor: Colors.surface },
  imageMissing: { alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.94)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { width: '100%', height: '100%' },
  checkWrap: { justifyContent: 'center', marginRight: 4 },
  input: { color: Colors.ink, padding: 0, margin: 0, paddingVertical: 4, textAlignVertical: 'top' },
  done: { color: Colors.inkMuted, textDecorationLine: 'line-through' },
  time: { fontVariant: ['tabular-nums'] },
  remove: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  sticky: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  webDock: { position: 'absolute', left: 0, right: 0, bottom: TabBarSpace - 8, alignItems: 'center', paddingHorizontal: Spacing.md },
  webToolbar: { width: '100%', maxWidth: MaxContentWidth, borderRadius: Radius.card, paddingBottom: Spacing.sm + 2 },
  toolbar: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.card,
    borderTopRightRadius: Radius.card,
    paddingTop: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chip: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: Colors.blue },
  iconChip: {
    width: 38,
    height: 34,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneButton: { height: 34, paddingHorizontal: 12, justifyContent: 'center' },
  swatchRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRingActive: { borderColor: Colors.ink },
  namedSwatch: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: Radius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: Colors.surfaceHigh,
  },
  swatch: { width: 20, height: 20, borderRadius: 10 },
});
