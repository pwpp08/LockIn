import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { DomeCard } from '@/components/dome-card';
import { PillButton } from '@/components/pill-button';
import { Screen } from '@/components/screen';
import { SortableList } from '@/components/sortable-list';
import { SwipeToDelete } from '@/components/swipe-to-delete';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { noteProgress, notePreview, type Note } from '@/features/notes/model';
import { NotesStore, useNotes } from '@/features/notes/store';
import { confirmAction } from '@/lib/confirm';

export default function NotesScreen() {
  // Day pages belong to the Ma screen; this list is the free-standing notes, in her own order.
  const notes = useNotes().filter((note) => note.day === null);

  const create = () => {
    const note = NotesStore.create();
    router.push({
      pathname: '/jegyzet/[id]',
      params: { id: note.id, uj: '1' },
    });
  };

  return (
    <Screen>
      <View style={styles.header}>
        <AppText variant="display" style={styles.flex}>
          Jegyzetek
        </AppText>
        {notes.length > 0 && <PillButton label="+ Új" onPress={create} style={styles.newButton} />}
      </View>
      <AppText color="inkMuted" style={styles.intro}>
        Tanuláshoz, ötletekhez, bármihez. Az itteni listák nem zárnak semmit: ami ma meg kell legyen, azt a Ma fülre
        írd.
      </AppText>

      {notes.length === 0 ? (
        <DomeCard mood="awake" accessory="glasses" look={-0.6} size={0.5}>
          <AppText variant="heading">Még üres</AppText>
          <AppText color="inkMuted">
            Egy jegyzetben szöveg és pipálható lista váltakozhat. A kész sor a helyén marad, csak áthúzva. A napi
            teendők a Ma fülön vannak, azok tartják zárva az appokat.
          </AppText>
          <PillButton label="Első jegyzet" onPress={create} style={styles.emptyButton} />
        </DomeCard>
      ) : (
        <SortableList
          items={notes}
          keyOf={(note) => note.id}
          gap={Spacing.sm + 4}
          onReorder={(next) => NotesStore.reorderFree(next.map((n) => n.id))}
          renderItem={(note, handle) => (
            <SwipeToDelete label="Jegyzet törlése" onDelete={() => askDelete(note)}>
              <NoteCard note={note} handle={handle} />
            </SwipeToDelete>
          )}
        />
      )}
    </Screen>
  );
}

function askDelete(note: Note) {
  confirmAction(
    'Törlöd a jegyzetet?',
    `„${note.title.trim() || 'Névtelen jegyzet'}” és minden sora törlődik, nem lehet visszahozni.`,
    'Törlés',
    () => NotesStore.remove(note.id),
  );
}

function NoteCard({ note, handle }: { note: Note; handle: ReactNode }) {
  const progress = noteProgress(note);
  const preview = notePreview(note);
  const allDone = progress.total > 0 && progress.done === progress.total;

  // The handle sits beside the tappable card, not inside it, so grabbing it never opens the note.
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/jegyzet/[id]', params: { id: note.id } })}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
        <AppText variant="heading" numberOfLines={1}>
          {note.title.trim() || 'Névtelen jegyzet'}
        </AppText>
        {preview !== '' && preview !== note.title && (
          <AppText color="inkMuted" numberOfLines={2}>
            {preview}
          </AppText>
        )}
        {progress.total > 0 && (
          <View style={styles.progressRow}>
            <View style={styles.track}>
              <View
                style={[
                  styles.bar,
                  {
                    width: `${(progress.done / progress.total) * 100}%`,
                    backgroundColor: allDone ? Colors.olive : Colors.blue,
                  },
                ]}
              />
            </View>
            <AppText variant="small" color="inkMuted">
              {progress.done} / {progress.total}
            </AppText>
          </View>
        )}
      </Pressable>
      <View style={styles.handleSlot}>{handle}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  flex: { flex: 1 },
  intro: { marginTop: -Spacing.sm },
  newButton: { minHeight: 44, paddingHorizontal: Spacing.md + 4 },
  emptyButton: { marginTop: Spacing.sm, alignSelf: 'flex-start' },
  handleSlot: {
    position: 'absolute',
    top: Spacing.lg - Spacing.sm,
    right: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    padding: Spacing.lg,
    paddingRight: Spacing.lg + 32,
    gap: Spacing.sm,
  },
  pressed: { opacity: 0.8 },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: 2,
  },
  track: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
  },
  bar: { height: 6, borderRadius: 3 },
});
