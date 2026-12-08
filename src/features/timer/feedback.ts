import * as Haptics from 'expo-haptics';

/** A segment ended and the next one starts. */
export function segmentDone() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

/** The whole chain is finished. */
export function chainDone() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 300);
}

/** A soft tick as each whole minute passes. */
export function minuteTick() {
  Haptics.selectionAsync();
}

/** Taps on the main controls. */
export function tap() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
