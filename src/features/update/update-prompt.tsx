import { router } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';

import { acceptOffer, currentVersion, snoozeOffer, useUpdateOffer } from './updater';

/**
 * The popup for a new version that the automatic check found. "Frissítés" opens
 * Beállítások (where the download progress shows) and starts the install; "Később"
 * (or back, or a tap outside) asks again in a few hours.
 */
export function UpdatePrompt() {
  const release = useUpdateOffer();
  const notes = release?.notes.trim();

  return (
    <Modal visible={release !== null} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={snoozeOffer}>
      {release && (
        <Animated.View entering={FadeIn.duration(150)} style={styles.backdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel="Később" onPress={snoozeOffer} style={StyleSheet.absoluteFill} />
          <Animated.View entering={ZoomIn.duration(180).springify().damping(18)} style={styles.card} accessibilityRole="alert">
            <View style={styles.badge}>
              <AppText variant="small" color="onAccent">
                Új verzió
              </AppText>
            </View>
            <AppText variant="heading">LockIn {release.version}</AppText>
            <AppText color="inkMuted">
              Most ez van fent: {currentVersion()}. Letöltöd és telepíted? Az adataid megmaradnak.
            </AppText>
            {notes ? (
              <ScrollView style={styles.notes} contentContainerStyle={styles.notesContent}>
                <AppText variant="small" color="inkMuted">
                  {notes}
                </AppText>
              </ScrollView>
            ) : null}
            <View style={styles.buttons}>
              <Pressable accessibilityRole="button" onPress={snoozeOffer} style={({ pressed }) => [styles.button, styles.later, pressed && styles.pressed]}>
                <AppText variant="bodyStrong">Később</AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  router.push('/beallitasok');
                  acceptOffer();
                }}
                style={({ pressed }) => [styles.button, styles.yes, pressed && styles.pressed]}>
                <AppText variant="bodyStrong" color="onAccent">
                  Frissítés
                </AppText>
              </Pressable>
            </View>
          </Animated.View>
        </Animated.View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(12, 11, 10, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.surface,
    borderRadius: Radius.card,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.olive,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  notes: { maxHeight: 160, backgroundColor: Colors.surfaceHigh, borderRadius: Radius.card / 2 },
  notesContent: { padding: Spacing.md },
  buttons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  button: { flex: 1, height: 50, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  later: { backgroundColor: Colors.surfaceHigh },
  yes: { backgroundColor: Colors.blue },
  pressed: { opacity: 0.8 },
});
