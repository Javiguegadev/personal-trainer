import { z } from 'zod';
import { MealTypeSchema } from './food';
import { IsoDateSchema } from './profile';

/** Limits of the photos kept with the meals (spec 043). */
export const MEAL_PHOTO_LIMITS = {
  /** Photos of one meal: a day and a type (AC4). A meal moved onto another may pass it (AC9). */
  perMeal: 3,
  /** Photos kept per user and UTC day (AC17). */
  perDay: 20,
  /** Longest side the app resizes the photo to, in pixels (AC5). */
  imageSideMax: 1024,
  /** Bytes of the file (AC5). */
  imageBytesMax: 1_000_000,
  /** Days of one read, as the food log. */
  rangeDaysMax: 31,
  /** A signed link of the app (AC16) and of the export (AC14). */
  urlSeconds: 60 * 60,
  exportUrlSeconds: 24 * 60 * 60,
  /** The photos of a meal left without foods wait this long for an undo (AC8). */
  emptyMealHours: 24,
} as const;

const datetime = z.iso.datetime({ offset: true });

/** A photo of a meal, which is a day and a type. */
export const MealPhotoSchema = z.object({
  id: z.uuid(),
  localDate: IsoDateSchema,
  mealType: MealTypeSchema,
  /** Pixels, so its frame has the right shape before it loads. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  createdAt: datetime,
  /** A link signed for this user; null when the file is missing (AC16). */
  url: z.string().nullable(),
  urlExpiresAt: datetime,
});
export type MealPhoto = z.infer<typeof MealPhotoSchema>;

/** `PUT /me/meal-photos/{id}`: the id is made by the device, so a retry keeps one photo. */
export const MealPhotoUploadSchema = z.object({
  localDate: IsoDateSchema,
  mealType: MealTypeSchema,
  image: z.object({
    mediaType: z.literal('image/jpeg'),
    /** Base64 without the `data:` prefix. */
    data: z.string().min(1),
  }),
});
export type MealPhotoUpload = z.infer<typeof MealPhotoUploadSchema>;

/** In lower case, as the database returns it: the id names the file. */
export const MealPhotoIdParamSchema = z.object({ id: z.uuid().toLowerCase() });

const DAY_MS = 86_400_000;

/** `GET /me/meal-photos`. */
export const MealPhotosQuerySchema = z
  .object({ from: IsoDateSchema, to: IsoDateSchema })
  .refine(({ from, to }) => {
    const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
    return days >= 1 && days <= MEAL_PHOTO_LIMITS.rangeDaysMax;
  });
export type MealPhotosQuery = z.infer<typeof MealPhotosQuerySchema>;

/** Oldest first; empty for the users who have no photos in the app (AC12). */
export const MealPhotosResponseSchema = z.object({ photos: z.array(MealPhotoSchema) });
export type MealPhotosResponse = z.infer<typeof MealPhotosResponseSchema>;

/** `PUT /me/meal-photos/settings`: "Guardar la foto con la comida" (AC1, AC11). */
export const MealPhotoSettingsUpdateSchema = z.object({ enabled: z.boolean() });
export type MealPhotoSettingsUpdate = z.infer<typeof MealPhotoSettingsUpdateSchema>;

/** `GET /me/meal-photos/settings`: also how many are kept, for "Fotos de tus comidas". */
export const MealPhotoSettingsSchema = MealPhotoSettingsUpdateSchema.extend({
  count: z.number().int().min(0),
});
export type MealPhotoSettings = z.infer<typeof MealPhotoSettingsSchema>;
