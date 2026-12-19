import * as ImagePicker from 'expo-image-picker';

import type { NoteImage } from './model';

export type ImageSource = 'library' | 'camera';

/** In the browser the file picker is all there is. */
export const CAN_USE_CAMERA = false;

/** Notes live in the browser's storage, which is small: pictures are shrunk to this many pixels a side. */
const MAX_SIDE = 1280;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Picks a picture and keeps it, shrunk, as a data URL inside the note. Null if the user backs out. */
export async function pickImage(_source: ImageSource): Promise<NoteImage | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const img = await loadImage(asset.uri);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.round(img.naturalWidth * scale);
  const height = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(img, 0, 0, width, height);
  if (asset.uri.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  return { uri: canvas.toDataURL('image/jpeg', 0.8), width, height };
}

/** Pictures are stored inside the notes themselves: nothing to tidy up. */
export function sweepUnusedImages(_used: Set<string>) {}
