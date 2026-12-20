import { Keyboard, Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { closeConfirm, usePendingConfirm } from '@/lib/confirm';

/**
 * Draws the yes/no dialogs that confirmAction asks for, in the app's own dark style
 * instead of the system's. Back or a tap outside cancels.
 */
export function ConfirmHost() {
  const request = usePendingConfirm();

  return (
    <Modal visible={request !== null} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={closeConfirm}>
      {request && (
        <Animated.View entering={FadeIn.duration(160)} style={styles.backdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel="Mégse" onPress={closeConfirm} style={StyleSheet.absoluteFill} />
          {/* The card fades in with the dimming, at its own size: no zoom or bounce. */}
          <View style={styles.card} accessibilityRole="alert">
            <AppText variant="heading">{request.title}</AppText>
            <AppText color="inkMuted">{request.message}</AppText>
            <View style={styles.buttons}>
              <Pressable
                accessibilityRole="button"
                onPress={closeConfirm}
                style={({ pressed }) => [styles.button, styles.cancel, pressed && styles.pressed]}>
                <AppText variant="bodyStrong">{request.noLabel ?? 'Mégse'}</AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  closeConfirm();
                  Keyboard.dismiss();
                  request.onYes();
                }}
                style={({ pressed }) => [styles.button, request.tone === 'accent' ? styles.accent : styles.yes, pressed && styles.pressed]}>
                <AppText variant="bodyStrong" color="onAccent">
                  {request.yesLabel}
                </AppText>
              </Pressable>
            </View>
          </View>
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
  buttons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  button: { flex: 1, height: 50, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: Colors.surfaceHigh },
  yes: { backgroundColor: Colors.danger },
  accent: { backgroundColor: Colors.blue },
  pressed: { opacity: 0.8 },
});
