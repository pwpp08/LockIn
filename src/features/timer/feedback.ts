import AppBlocker from '@modules/app-blocker';
import * as Haptics from 'expo-haptics';

// In the Android build the phone itself rings and vibrates at a segment's end
// (see TimerAlarm.kt, set in Beállítások), also when the app sleeps. These are
// only for a build without it.

/** A segment ended and the next one starts. */
export function segmentDone() {
  if (AppBlocker) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

/** The whole chain is finished. */
export function chainDone() {
  if (AppBlocker) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 300);
}

/** A soft tick as each whole minute passes. */
export function minuteTick() {
  Haptics.selectionAsync();
}

/** Taps on the main controls; they also silence a ringing alert. */
export function tap() {
  AppBlocker?.stopAlert();
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
