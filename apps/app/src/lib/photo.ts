import {
  LABEL_SCAN_LIMITS,
  MEAL_PHOTO_LIMITS,
  type ImageUpload,
  type MealPhotoUpload,
} from '@pt/contracts';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

type KeptImage = MealPhotoUpload['image'];

export type PickedPhoto<Image = ImageUpload> =
  | { status: 'ok'; image: Image }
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
 * The photo goes to the API and is written nowhere on the device.
 *
 * Call it straight from a button press: a browser only opens its picker during a user gesture.
 */
export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto> {
  return pick(source, preparePhoto);
}

/** A photo to keep with a meal, without the AI (spec 043 AC4, AC5). Also straight from a press. */
export async function pickMealPhoto(source: 'camera' | 'library'): Promise<PickedPhoto<KeptImage>> {
  return pick(source, (photo) => smallPhoto(photo.uri));
}

async function pick<Image>(
  source: 'camera' | 'library',
  prepare: (photo: ImagePicker.ImagePickerAsset) => Promise<Image>,
): Promise<PickedPhoto<Image>> {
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

  return { status: 'ok', image: await prepare(asset) };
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
  return { mediaType: 'image/jpeg', data: await jpeg(await context.renderAsync(), JPEG_QUALITY) };
}

type Rendered = Awaited<ReturnType<ReturnType<typeof ImageManipulator.manipulate>['renderAsync']>>;

async function jpeg(rendered: Rendered, compress: number): Promise<string> {
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  const data = saved.base64 ?? dataUriBase64(saved.uri);
  if (!data) throw new Error('photo: the image has no data');
  return data;
}

/** Less quality only for the rare photo over the limit of the API. */
const KEPT_QUALITIES = [0.7, 0.5, 0.3];
const KEPT_BASE64_MAX = Math.floor((MEAL_PHOTO_LIMITS.imageBytesMax * 4) / 3);

/** The copy that is kept: at most 1024 px on its longest side and 1 MB (spec 043 AC5). */
async function smallPhoto(uri: string): Promise<KeptImage> {
  const side = MEAL_PHOTO_LIMITS.imageSideMax;
  const context = ImageManipulator.manipulate(uri);
  let rendered = await context.renderAsync();
  if (Math.max(rendered.width, rendered.height) > side) {
    context.resize(rendered.width >= rendered.height ? { width: side } : { height: side });
    rendered = await context.renderAsync();
  }
  let data = '';
  for (const quality of KEPT_QUALITIES) {
    data = await jpeg(rendered, quality);
    if (data.length <= KEPT_BASE64_MAX) break;
  }
  return { mediaType: 'image/jpeg', data };
}

/**
 * The photo the AI read, as it is kept with the meal (spec 043 AC2). One that cannot be made smaller goes
 * as it is: the API refuses it and the meal says so.
 */
export async function photoToKeep(image: ImageUpload): Promise<KeptImage> {
  try {
    return await smallPhoto(`data:${image.mediaType};base64,${image.data}`);
  } catch {
    return { mediaType: 'image/jpeg', data: image.data };
  }
}
