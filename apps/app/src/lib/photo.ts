import { LABEL_SCAN_LIMITS, type ImageUpload } from '@pt/contracts';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export type PickedPhoto =
  | { status: 'ok'; image: ImageUpload }
  | { status: 'cancelled' }
  /** The user refused the camera permission. */
  | { status: 'denied' };

/** JPEG quality of the photo sent to the API: a label stays readable and the upload stays small. */
const JPEG_QUALITY = 0.8;

/** The base64 part of a `data:` URI, for platforms that return the image that way. */
function dataUriBase64(uri: string): string | null {
  const match = /^data:[^;]+;base64,(.+)$/.exec(uri);
  return match ? (match[1] ?? null) : null;
}

/**
 * A photo for the AI: a nutrition label (spec 006 AC14) or a plate (spec 007 AC3): taken with the system camera or
 * picked from the library, resized on the device to 1568 px on its longest side and encoded as JPEG.
 * The photo goes to the API and is kept nowhere on the device.
 *
 * Call it straight from a button press: a browser only opens its picker during a user gesture.
 */
export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return { status: 'denied' };
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const picked =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return { status: 'cancelled' };

  return { status: 'ok', image: await preparePhoto(asset) };
}

/** A photo resized on the device to what the API takes, from the picker or the in-app camera (spec 038). */
export async function preparePhoto(photo: {
  uri: string;
  width: number;
  height: number;
}): Promise<ImageUpload> {
  const side = LABEL_SCAN_LIMITS.imageSideMax;
  const context = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > side) {
    context.resize(photo.width >= photo.height ? { width: side } : { height: side });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: JPEG_QUALITY,
    base64: true,
  });
  const data = saved.base64 ?? dataUriBase64(saved.uri);
  if (!data) throw new Error('preparePhoto: the image has no data');
  return { mediaType: 'image/jpeg', data };
}
