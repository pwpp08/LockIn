import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView, useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors, MaxContentWidth, Radius, Spacing, TabBarSpace, Type } from '@/constants/theme';
import { Dock } from '@/components/dock';
import { closeSwipedRowOutside } from '@/components/swipe-to-delete';
import { confirmAction } from '@/lib/confirm';
import { useCenteredBottomOffset } from '@/lib/keyboard';

import { TOOLBAR_SPACE, WEB_GROW, useBlockEditor } from './block-editor';
import { CAN_USE_CAMERA, pickImage, type ImageSource } from './images';
import { noteProgress, type Note } from './model';
import { NotesStore, getNote, useNote } from './store';

type EditorProps = {
  id: string;
  focusTitle: boolean;
  /**
   * Shown beside the notes list (tablet, computer) instead of as its own page:
   * no back button, room for the tab bar, and deleting calls `onClose`.
   */
  embedded?: boolean;
  onClose?: () => void;
};

export function NoteEditor({ id, focusTitle, embedded = false, onClose = () => router.back() }: EditorProps) {
  const note = useNote(id);

  // A note opened and left untouched disappears instead of cluttering the list.
  useEffect(() => () => NotesStore.removeIfEmpty(id), [id]);

  if (!note) {
    return (
      <View style={styles.missing}>
        <AppText color="inkMuted">Ez a jegyzet már nincs meg.</AppText>
      </View>
    );
  }
  return <Editor note={note} focusTitle={focusTitle} embedded={embedded} onClose={onClose} />;
}

function Editor({ note, focusTitle, embedded, onClose }: { note: Note; focusTitle: boolean; embedded: boolean; onClose(): void }) {
  const insets = useSafeAreaInsets();
  const [sorted, setSorted] = useState(false);
  const progress = noteProgress(note);
  const mixed = new Set(note.blocks.filter((b) => b.type === 'task').map((b) => b.importance)).size > 1;
  const editor = useBlockEditor({
    blocks: note.blocks,
    read: () => getNote(note.id)?.blocks ?? [],
    write: (next) => NotesStore.setBlocks(note.id, next),
    sorted,
    prune: 'tasks',
    background: Colors.bg,
    noteId: () => note.id,
    day: note.day,
  });
  const bottomOffset = useCenteredBottomOffset(TOOLBAR_SPACE);
  const typing = useKeyboardState((state) => state.isVisible);

  const [picking, setPicking] = useState(false);
  const addImage = async (source: ImageSource) => {
    if (picking) return;
    setPicking(true);
    Keyboard.dismiss();
    try {
      const image = await pickImage(source);
      if (image) editor.insertImage(image);
    } catch (error) {
      console.warn('Nem sikerült a képet hozzáadni', error);
    } finally {
      setPicking(false);
    }
  };

  const remove = () =>
    confirmAction('Törlöd a jegyzetet?', 'A benne lévő feladatok is törlődnek, és nem lehet visszahozni.', 'Törlés', () => {
      NotesStore.remove(note.id);
      onClose();
    });

  return (
    <View
      style={styles.root}
      // Sees every touch start without taking it, to slide an open swiped line back.
      onStartShouldSetResponderCapture={(e) => {
        closeSwipedRowOutside(e.nativeEvent.pageX, e.nativeEvent.pageY);
        return false;
      }}>
      <View style={[styles.header, { paddingTop: insets.top + Spacing.sm }]}>
        {!embedded && (
          <IconButton label="Vissza" onPress={() => router.back()}>
            <Path d="M14 5 L7 12 L14 19" stroke={Colors.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </IconButton>
        )}
        <View style={styles.flex} />
        {(mixed || sorted) && (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: sorted }}
            onPress={() => setSorted(!sorted)}
            style={[styles.sortToggle, sorted && styles.sortToggleOn]}>
            <AppText variant="small" color={sorted ? 'onAccent' : 'ink'}>
              Rendezés: fontosság
            </AppText>
          </Pressable>
        )}
        <IconButton label="Jegyzet törlése" onPress={remove}>
          <Path
            d="M5 7 H19 M10 7 V5 H14 V7 M7 7 L8 19 H16 L17 7"
            stroke={Colors.inkMuted}
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </IconButton>
      </View>

      <KeyboardAwareScrollView
        style={styles.flex}
        bottomOffset={bottomOffset}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + (typing ? bottomOffset : TOOLBAR_SPACE + (embedded ? TabBarSpace : 0)) }]}>
        <TextInput
          value={note.title}
          onChangeText={(title) => NotesStore.setTitle(note.id, title)}
          placeholder="Cím"
          placeholderTextColor={Colors.inkMuted}
          autoFocus={focusTitle}
          multiline
          submitBehavior="submit"
          onSubmitEditing={() => editor.append(note.blocks.at(-1)?.type === 'task' ? 'task' : 'text')}
          // The browser doesn't honour submitBehavior on a multiline field: Enter would break the title.
          onKeyPress={(e) => {
            if (Platform.OS !== 'web' || e.nativeEvent.key !== 'Enter') return;
            e.preventDefault();
            editor.append(note.blocks.at(-1)?.type === 'task' ? 'task' : 'text');
          }}
          style={[Type.title, styles.title, WEB_GROW]}
        />
        {progress.total > 0 && (
          <AppText variant="small" color="inkMuted">
            {progress.done} / {progress.total} kész
          </AppText>
        )}

        <View style={styles.blocks}>{editor.list}</View>

        <View style={styles.addRow}>
          <AddButton label="+ Szöveg" onPress={() => editor.append('text')} />
          <AddButton label="+ Lista" onPress={() => editor.append('task')} />
          <AddButton label="+ Kép" onPress={() => addImage('library')} />
          {CAN_USE_CAMERA && <AddButton label="+ Fotó" onPress={() => addImage('camera')} />}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Új sor"
          onPress={() => editor.append(note.blocks.at(-1)?.type === 'task' ? 'task' : 'text')}
          style={styles.tail}
        />
      </KeyboardAwareScrollView>
      {/* Beside the list (two panes) the screen around it already has one. */}
      {!embedded && <Dock bottom={insets.bottom + Spacing.md} />}

      {editor.overlay}
    </View>
  );
}

function AddButton({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}>
      <AppText variant="small" color="inkMuted">
        {label}
      </AppText>
    </Pressable>
  );
}

function IconButton({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={styles.iconButton}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        {children}
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bg },
  flex: { flex: 1 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortToggle: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    justifyContent: 'center',
  },
  sortToggleOn: { backgroundColor: Colors.blue },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    gap: Spacing.sm,
  },
  title: { color: Colors.ink, padding: 0 },
  blocks: { marginTop: Spacing.sm },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.sm },
  addButton: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.line,
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  tail: { minHeight: 160 },
});
