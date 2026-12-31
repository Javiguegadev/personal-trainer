/** The photos of the meals in the mock backend (spec 043): the picture is kept as a `data:` link. */
import {
  MEAL_PHOTO_LIMITS,
  type MealPhoto,
  type MealPhotoUpload,
  type MealType,
} from '@pt/contracts';
import { cleanJpeg } from '@pt/core';

type StoredPhoto = Omit<MealPhoto, 'url' | 'urlExpiresAt'> & { data: string };

export interface MockMealPhotoRecord {
  mealPhotos: StoredPhoto[];
  keepMealPhotos: boolean;
}

export const emptyMealPhotoRecord = (): MockMealPhotoRecord => ({
  mealPhotos: [],
  keepMealPhotos: false,
});

const decode = (data: string) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0));

export type MockPhotoRefusal = 'invalid' | 'meal_full' | 'daily_limit';

/** The API's rules, in its order: the photo itself, the same id again, the meal, the day. */
export function addMockPhoto(
  record: MockMealPhotoRecord,
  id: string,
  { localDate, mealType, image }: MealPhotoUpload,
  now: Date,
): StoredPhoto | MockPhotoRefusal {
  const picture = cleanJpeg(decode(image.data));
  if (!picture || Math.max(picture.width, picture.height) > MEAL_PHOTO_LIMITS.imageSideMax) {
    return 'invalid';
  }
  const stored = record.mealPhotos.find((p) => p.id === id);
  if (stored) return stored;
  const meal = record.mealPhotos.filter(
    (p) => p.localDate === localDate && p.mealType === mealType,
  );
  if (meal.length >= MEAL_PHOTO_LIMITS.perMeal) return 'meal_full';
  const today = now.toISOString().slice(0, 10);
  if (
    record.mealPhotos.filter((p) => p.createdAt.startsWith(today)).length >=
    MEAL_PHOTO_LIMITS.perDay
  ) {
    return 'daily_limit';
  }
  const { width, height } = picture;
  const createdAt = now.toISOString();
  const photo = { id, localDate, mealType, width, height, createdAt, data: image.data };
  record.mealPhotos = [...record.mealPhotos, photo];
  return photo;
}

export const mockPhotoView = ({ data, ...photo }: StoredPhoto, now: Date): MealPhoto => ({
  ...photo,
  url: `data:image/jpeg;base64,${data}`,
  urlExpiresAt: new Date(now.getTime() + MEAL_PHOTO_LIMITS.urlSeconds * 1000).toISOString(),
});

/** The last food of a meal went to another one (AC9). */
export function followMockMeal(
  record: MockMealPhotoRecord,
  live: readonly { localDate: string; mealType: MealType }[],
  from: { localDate: string; mealType: MealType },
  to: { localDate: string; mealType: MealType },
) {
  const same = (m: { localDate: string; mealType: MealType }) =>
    m.localDate === from.localDate && m.mealType === from.mealType;
  if (live.some(same)) return;
  record.mealPhotos = record.mealPhotos.map((p) =>
    same(p) ? { ...p, localDate: to.localDate, mealType: to.mealType } : p,
  );
}
