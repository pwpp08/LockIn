import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View, type TextStyle } from 'react-native';
import { KeyboardStickyView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { CheckBox } from '@/components/check-box';
import { Colors, MaxContentWidth, Radius, Spacing, TabBarSpace, Type } from '@/constants/theme';

import { IMPORTANCE_LABEL, newBlock, sortByImportance, type Block, type BlockType, type Importance } from './model';

/** Room the toolbar takes above the keyboard; scroll views keep the focused line clear of it. */
export const TOOLBAR_SPACE = 104;

const BLUR_GRACE_MS = 250;

type Input = ComponentRef<typeof TextInput>;

type Options = {
  blocks: Block[];
  /** Reads the stored lines at the moment of an edit (events can arrive before a re-render). */
  read(): Block[];
  write(next: Block[]): void;
  /** Show tasks important-first inside each list; only the view changes. */
  sorted: boolean;
  /** An empty line left behind is removed: 'tasks' only (notes keep blank text lines as spacing), or 'all'. */
  prune: 'tasks' | 'all';
};

/**
 * Lines of text, subheadings and tickable tasks, mixed in any order, like a notes
 * app's checklist. A ticked task stays where it is, struck through. Returns the
 * rendered lines and the formatting toolbar, which the screen places outside its
 * scroll view so it can ride on top of the keyboard.
 */
export function useBlockEditor({ blocks, read, write, sorted, prune }: Options) {
  const inputs = useRef(new Map<string, Input>());
  const pendingFocus = useRef<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  /** The line holding the cursor right now (state lags a render behind). */
  const focusedRef = useRef<string | null>(null);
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
    // Enter on an empty task ends the list, like any checklist editor.
    if (block.type === 'task' && block.text.trim() === '') {
      update(id, { type: 'text' });
      return;
    }
    const next = block.type === 'task' ? newBlock('task', { importance: block.importance }) : newBlock('text');
    write([...all.slice(0, i + 1), next, ...all.slice(i + 1)]);
    pendingFocus.current = next.id;
  };

  const onBackspaceEmpty = (id: string) => {
    const all = read();
    const i = all.findIndex((b) => b.id === id);
    const block = all[i];
    if (!block) return;
    if (block.type !== 'text') {
      update(id, { type: 'text' });
      return;
    }
    const target = all[i - 1] ?? all[i + 1];
    if (!target) return;
    write(all.filter((b) => b.id !== id));
    pendingFocus.current = target.id;
  };

  const onFocus = (id: string) => {
    focusedRef.current = id;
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
    if (!block || block.text.trim() !== '') return;
    if (prune === 'tasks' && block.type !== 'task') return;
    if (prune === 'tasks' && all.length === 1) {
      update(id, { type: 'text' });
      return;
    }
    write(all.filter((b) => b.id !== id));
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
    if (last && last.text.trim() === '') {
      if (last.type !== type) update(last.id, { type });
      inputs.current.get(last.id)?.focus();
      return;
    }
    const next = newBlock(type, type === 'task' && last?.type === 'task' ? { importance: last.importance } : undefined);
    write([...all, next]);
    pendingFocus.current = next.id;
  };

  const shown = sorted ? sortByImportance(blocks) : blocks;
  const focused = blocks.find((b) => b.id === focusedId) ?? null;

  const list = (
    <View style={styles.blocks}>
      {shown.map((block) => (
        <BlockRow
          key={block.id}
          block={block}
          setInput={(el) => {
            if (el) inputs.current.set(block.id, el);
            else inputs.current.delete(block.id);
          }}
          onChangeText={(text) => update(block.id, { text })}
          onToggle={() => update(block.id, { done: !block.done })}
          onSubmit={() => onSubmit(block.id)}
          onBackspaceEmpty={() => onBackspaceEmpty(block.id)}
          onFocus={() => onFocus(block.id)}
          onBlur={() => onBlur(block.id)}
        />
      ))}
    </View>
  );

  const toolbar =
    focused && (Platform.OS === 'web' || keyboardVisible) ? (
      <ToolbarDock>
        <Toolbar
          block={focused}
          onType={(type) => restyle(focused.id, { type })}
          onImportance={(importance) => restyle(focused.id, { importance })}
        />
      </ToolbarDock>
    ) : null;

  return { list, toolbar, append, editing: focused !== null };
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

function BlockRow({
  block,
  setInput,
  onChangeText,
  onToggle,
  onSubmit,
  onBackspaceEmpty,
  onFocus,
  onBlur,
}: {
  block: Block;
  setInput(el: Input | null): void;
  onChangeText(text: string): void;
  onToggle(): void;
  onSubmit(): void;
  onBackspaceEmpty(): void;
  onFocus(): void;
  onBlur(): void;
}) {
  const isTask = block.type === 'task';
  const textStyle = textStyleFor(block);
  return (
    <View style={[styles.blockRow, block.type === 'heading' && styles.headingRow]}>
      {isTask && (
        <View style={[styles.checkWrap, { height: textStyle.lineHeight }]}>
          <CheckBox checked={block.done} onToggle={onToggle} label={block.text || 'Feladat'} size={block.importance === 'low' ? 22 : 26} />
        </View>
      )}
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
        style={[textStyle, styles.input, isTask && block.done && styles.done]}
      />
    </View>
  );
}

export function textStyleFor(block: Pick<Block, 'type' | 'importance'>): TextStyle & { lineHeight: number } {
  if (block.type === 'heading') return Type.heading;
  if (block.type === 'text') return Type.body;
  return block.importance === 'high' ? Type.taskHigh : block.importance === 'low' ? Type.taskLow : Type.taskNormal;
}

const TYPES: { type: BlockType; label: string }[] = [
  { type: 'text', label: 'Szöveg' },
  { type: 'heading', label: 'Alcím' },
  { type: 'task', label: 'Feladat' },
];
const IMPORTANCES: Importance[] = ['high', 'normal', 'low'];

function Toolbar({
  block,
  onType,
  onImportance,
}: {
  block: Block;
  onType(type: BlockType): void;
  onImportance(importance: Importance): void;
}) {
  return (
    <>
      <View style={styles.toolRow}>
        {TYPES.map((t) => (
          <Chip key={t.type} label={t.label} active={block.type === t.type} onPress={() => onType(t.type)} />
        ))}
        <View style={styles.flex} />
        <Pressable accessibilityRole="button" onPress={() => Keyboard.dismiss()} hitSlop={8} style={styles.doneButton}>
          <AppText variant="small">Kész</AppText>
        </Pressable>
      </View>
      {block.type === 'task' && (
        <View style={styles.toolRow}>
          {IMPORTANCES.map((importance) => (
            <Chip
              key={importance}
              label={IMPORTANCE_LABEL[importance]}
              active={block.importance === importance}
              onPress={() => onImportance(importance)}
            />
          ))}
        </View>
      )}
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
  blocks: { gap: 6 },
  blockRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm + 4 },
  headingRow: { marginTop: Spacing.sm },
  checkWrap: { justifyContent: 'center' },
  input: { flex: 1, color: Colors.ink, padding: 0, margin: 0, textAlignVertical: 'top' },
  done: { color: Colors.inkMuted, textDecorationLine: 'line-through' },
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
  doneButton: { height: 34, paddingHorizontal: 12, justifyContent: 'center' },
});
