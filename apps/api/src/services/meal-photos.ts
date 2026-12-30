import {
  MEAL_PHOTO_LIMITS,
  type MealPhoto,
  type MealPhotoSettings,
  type MealPhotoUpload,
} from '@pt/contracts';
import { addDays, cleanJpeg, mealPhotosAllowed } from '@pt/core';
import type { Deps, StoredMealPhoto } from '../deps';
import { utcDayStart } from '../images';
import { mealPhotoPath } from '../store/meal-photo-store';

type PhotoDeps = Pick<Deps, 'store' | 'photoFiles' | 'monitor' | 'now'>;

const HOUR_MS = 3_600_000;
/** A file without its row for less than this may be an upload still running. */
const ORPHAN_HOURS = 1;
const ORPHANS_PER_NIGHT = 1000;

/** The failure is reported and what the user asked for goes on. */
function report(deps: Pick<Deps, 'monitor'>, error: unknown, step: string, userId: string | null) {
  deps.monitor.exception(error, {
    route: `meal-photos:${step}`,
    method: 'JOB',
    requestId: step,
    userId,
  });
}

/** Whether this user has photos in the app (AC12), read again on every request. */
export async function photosAllowed(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
): Promise<boolean> {
  const { profile } = await deps.store.getMe(userId);
  return (
    profile !== null &&
    mealPhotosAllowed({
      safetyFlags: profile.safetyFlags,
      birthDate: profile.birthDate,
      today: deps.now().toISOString().slice(0, 10),
    })
  );
}

/** The photos with links signed for `seconds`; a link that cannot be made is null (AC16). */
export async function withLinks(
  deps: PhotoDeps,
  userId: string,
  photos: readonly StoredMealPhoto[],
  seconds: number,
): Promise<MealPhoto[]> {
  const path = (photo: StoredMealPhoto) => mealPhotoPath(userId, photo.id);
  const urlExpiresAt = new Date(deps.now().getTime() + seconds * 1000).toISOString();
  let urls: ReadonlyMap<string, string> = new Map();
  try {
    urls = await deps.photoFiles.sign(photos.map(path), seconds);
  } catch (error) {
    report(deps, error, 'sign', userId);
  }
  return photos.map((photo) => ({ ...photo, url: urls.get(path(photo)) ?? null, urlExpiresAt }));
}

export type UploadResult =
  | { status: 'ok'; photo: MealPhoto }
  | { status: 'invalid'; field: 'image' | 'localDate' }
  | { status: 'too_large' | 'meal_full' | 'daily_limit' | 'taken' };

/**
 * Keeps a photo (AC2, AC4, AC5): the file first, without its metadata, and then the row, which checks the
 * limits again. A refused row takes its file with it.
 */
export async function uploadMealPhoto(
  deps: PhotoDeps,
  userId: string,
  id: string,
  upload: MealPhotoUpload,
): Promise<UploadResult> {
  const now = deps.now();
  // The user's day may be ahead of the server's by one.
  if (upload.localDate > addDays(now.toISOString().slice(0, 10), 1)) {
    return { status: 'invalid', field: 'localDate' };
  }
  const raw = Buffer.from(upload.image.data, 'base64');
  if (raw.length > MEAL_PHOTO_LIMITS.imageBytesMax) return { status: 'too_large' };
  const photo = cleanJpeg(raw);
  if (!photo || Math.max(photo.width, photo.height) > MEAL_PHOTO_LIMITS.imageSideMax) {
    return { status: 'invalid', field: 'image' };
  }

  const { localDate, mealType } = upload;
  const path = mealPhotoPath(userId, id);
  const since = utcDayStart(now);
  let stored = await deps.store.checkMealPhoto(userId, { id, localDate, mealType }, since);
  if (typeof stored === 'string') return { status: stored };
  if (!stored) await deps.photoFiles.put(path, photo.bytes);
  stored ??= await deps.store.addMealPhoto(
    userId,
    {
      id,
      localDate,
      mealType,
      width: photo.width,
      height: photo.height,
      bytes: photo.bytes.length,
      createdAt: now.toISOString(),
    },
    since,
  );
  if (typeof stored === 'string') {
    await removeFiles(deps, userId, [path]);
    return { status: stored };
  }
  const [linked] = await withLinks(deps, userId, [stored], MEAL_PHOTO_LIMITS.urlSeconds);
  return { status: 'ok', photo: linked! };
}

/** The daily job deletes what could not be deleted here, once it has no row. */
async function removeFiles(deps: PhotoDeps, userId: string, paths: string[]): Promise<void> {
  try {
    await deps.photoFiles.remove(paths);
  } catch (error) {
    report(deps, error, 'delete', userId);
  }
}

/** "Quitar foto" (AC7): at once, also when it does not exist. */
export async function deleteMealPhoto(deps: PhotoDeps, userId: string, id: string): Promise<void> {
  if (await deps.store.deleteMealPhoto(userId, id)) {
    await removeFiles(deps, userId, [mealPhotoPath(userId, id)]);
  }
}

/** "Borrar todas las fotos" (AC11), and the files of an account about to be deleted (AC15). */
export async function deleteAllMealPhotos(deps: PhotoDeps, userId: string): Promise<void> {
  await deps.store.deleteMealPhotos(userId);
  try {
    await deps.photoFiles.remove(await deps.store.listMealPhotoFiles(userId));
  } catch (error) {
    report(deps, error, 'delete', userId);
  }
}

export async function setKeepMealPhotos(
  deps: PhotoDeps,
  userId: string,
  enabled: boolean,
): Promise<MealPhotoSettings | null> {
  if (!(await deps.store.setKeepMealPhotos(userId, enabled, deps.now()))) return null;
  return deps.store.getMealPhotoSettings(userId);
}

/**
 * The daily cron (AC8, AC15): the photos of meals without foods for 24 hours, and then the files without
 * a row or an account. A failure is reported and never stops the rest of the cron.
 */
export async function sweepMealPhotos(
  deps: PhotoDeps,
): Promise<{ deletedPhotos: number; deletedPhotoFiles: number }> {
  const before = (hours: number) => new Date(deps.now().getTime() - hours * HOUR_MS);
  const done = { deletedPhotos: 0, deletedPhotoFiles: 0 };
  try {
    const empty = await deps.store.deleteEmptyMealPhotos(before(MEAL_PHOTO_LIMITS.emptyMealHours));
    done.deletedPhotos = empty.length;
    await deps.photoFiles.remove(empty);
    const orphans = await deps.store.listOrphanMealPhotoFiles(
      before(ORPHAN_HOURS),
      ORPHANS_PER_NIGHT,
    );
    await deps.photoFiles.remove(orphans);
    done.deletedPhotoFiles = orphans.length;
  } catch (error) {
    report(deps, error, 'sweep', null);
  }
  return done;
}
