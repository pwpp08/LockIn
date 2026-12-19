import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { newId, type NoteImage } from './model';

export type ImageSource = 'library' | 'camera';

/** The phone can take a photo as well as pick one. */
export const CAN_USE_CAMERA = true;

function imageDir(): Directory {
  const dir = new Directory(Paths.document, 'note-images');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/**
 * Opens the gallery (or the camera) (or take one) and keeps a copy in the app's own folder,
 * because the picker's file sits in a cache the system may empty. Null if the user backs out.
 */
export async function pickImage(source: ImageSource): Promise<NoteImage | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return null;
  }
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const picked = new File(asset.uri);
  const ext = picked.extension || '.jpg';
  const kept = new File(imageDir(), `${newId()}${ext}`);
  picked.copySync(kept);
  return { uri: kept.uri, width: asset.width, height: asset.height };
}

/** Deletes the kept pictures no note points at any more. */
export function sweepUnusedImages(used: Set<string>) {
  try {
    for (const entry of imageDir().list()) {
      if (entry instanceof File && !used.has(entry.uri)) entry.delete();
    }
  } catch {
    // Tidying up can wait for the next start.
  }
}
