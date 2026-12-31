import { Image } from 'expo-image';

/**
 * Forgets the pictures the device keeps to show them without a connection (spec 043): after deleting a
 * photo, and when signing out. The ones still kept load again. A browser keeps its own cache.
 */
export function clearPhotoCache(): void {
  Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => undefined);
}
