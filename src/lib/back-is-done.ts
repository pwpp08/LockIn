import { useEffect } from 'react';
import { BackHandler, Keyboard, TextInput, type NativeEventSubscription } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';

/**
 * While something is being typed, Android's back gesture works like "Kész": it
 * closes the keyboard and leaves the field (which saves the line), instead of
 * leaving the screen or the app. With nothing focused, back does what it always did.
 *
 * The listener is added again each time the keyboard opens, so it runs before the
 * screens' and the navigator's own back handlers (the newest one is asked first).
 */
export function useBackIsDone() {
  useEffect(() => {
    let back: NativeEventSubscription | null = null;
    const listen = () => {
      back?.remove();
      back = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!TextInput.State.currentlyFocusedInput()) return false;
        Keyboard.dismiss();
        return true;
      });
    };
    listen();
    const shown = KeyboardEvents.addListener('keyboardWillShow', listen);
    return () => {
      shown.remove();
      back?.remove();
    };
  }, []);
}

/**
 * For a Modal's onRequestClose (back inside a modal skips BackHandler): back while
 * typing in it only closes the keyboard; the next back closes the modal.
 */
export function backIsDoneThen(close: () => void): () => void {
  return () => {
    if (TextInput.State.currentlyFocusedInput()) Keyboard.dismiss();
    else close();
  };
}
