import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';
import { Dimensions, Platform, useWindowDimensions } from 'react-native';

/** Android's own line between phones and tablets: the shorter side is at least 600 dp. */
const TABLET_SHORT_SIDE = 600;
/** From this window width there is room for two columns (a tablet on its side, a big tablet, a computer). */
const TWO_PANE_WIDTH = 900;

export function isTabletScreen(): boolean {
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) >= TABLET_SHORT_SIDE;
}

export function useLayout() {
  const { width, height } = useWindowDimensions();
  return {
    /** Two columns side by side (notes list + open note, timer dome + clock). */
    twoPane: width >= TWO_PANE_WIDTH,
    landscape: width > height,
  };
}

/** Phones stay upright as before; tablets turn with the device. */
export function useOrientationPolicy() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const apply = () =>
      (isTabletScreen() ? ScreenOrientation.unlockAsync() : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)).catch(
        () => {},
      );
    apply();
    // A foldable opened or closed changes which one it is.
    const sub = Dimensions.addEventListener('change', apply);
    return () => sub.remove();
  }, []);
}
