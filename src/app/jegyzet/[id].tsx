import { useLocalSearchParams } from 'expo-router';

import { NoteEditor } from '@/features/notes/note-editor';

export default function NoteScreen() {
  const { id, uj } = useLocalSearchParams<{ id: string; uj?: string }>();
  return <NoteEditor id={id} focusTitle={uj === '1'} />;
}
