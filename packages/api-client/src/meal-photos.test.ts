import type { MealPhotoSettings, MealPhotosResponse, MealType } from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ApiError, type ApiClient } from './client';
import { foodKeys, registerFoodMutations, type SaveMealItemVariables } from './foods';
import {
  deleteAllMealPhotosMutationOptions,
  deleteMealPhotoMutationOptions,
  dismissMealPhotoUpload,
  mealPhotoKeys,
  mealPhotoSettingsMutationOptions,
  mealPhotoSettingsQueryOptions,
  mealPhotosQueryOptions,
  mealPhotoUploadState,
  photosOfMeal,
  uploadMealPhotoMutationOptions,
  type UploadMealPhotoVariables,
} from './meal-photos';
import { ONBOARDED, reviewHistory } from './test/review-history';

/** The photos of the meals on the device and in the mock backend (spec 043). */
const RANGE = { from: '2026-11-05', to: ONBOARDED };
const photoId = (n: number) => `a0000000-0000-4000-8000-00000000000${n}`;
const segment = (marker: number, data: number[]) => [0xff, marker, 0, data.length + 2, ...data];
const JPEG = btoa(
  String.fromCharCode(
    ...[0xff, 0xd8],
    ...segment(0xc0, [8, 3, 0, 4, 0, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...[1, 2, 3, 0xff, 0xd9],
  ),
);

const photo = (n: number, mealType: MealType = 'lunch'): UploadMealPhotoVariables => ({
  id: photoId(n),
  localDate: ONBOARDED,
  mealType,
  image: { mediaType: 'image/jpeg', data: JPEG },
});

async function setup() {
  const h = reviewHistory();
  await h.onboard();
  h.at(ONBOARDED);
  const queryClient = new QueryClient();
  let failing: Error | null = null;
  const api: ApiClient = {
    ...h.api(),
    saveMealPhoto: (...args) =>
      failing ? Promise.reject(failing) : h.api().saveMealPhoto(...args),
  };
  await queryClient.fetchQuery(mealPhotosQueryOptions(api, RANGE));
  await queryClient.fetchQuery(mealPhotoSettingsQueryOptions(api));
  return {
    h,
    api,
    queryClient,
    fail: (error: Error | null) => void (failing = error),
    upload: (variables: UploadMealPhotoVariables) =>
      new MutationObserver(queryClient, uploadMealPhotoMutationOptions(api, queryClient)).mutate(
        variables,
      ),
    cached: () => queryClient.getQueryData<MealPhotosResponse>(mealPhotoKeys.range(RANGE))!.photos,
    settings: () => queryClient.getQueryData<MealPhotoSettings>(mealPhotoKeys.settings),
    uploads: () =>
      queryClient
        .getMutationCache()
        .findAll({ mutationKey: mealPhotoKeys.upload })
        .map(mealPhotoUploadState)
        .filter((u) => u !== null),
  };
}

describe('the photos on the device', () => {
  it('shows an uploaded photo at once and forgets the picture that was sent', async () => {
    const t = await setup();
    await t.upload(photo(1));
    expect(photosOfMeal(t.cached(), ONBOARDED, 'lunch')).toMatchObject([
      { id: photoId(1), width: 1024, height: 768 },
    ]);
    expect(photosOfMeal(t.cached(), ONBOARDED, 'dinner')).toEqual([]);
    expect(t.uploads()).toEqual([]);
  });

  it('keeps a failed upload to send it again, with the same id (AC3)', async () => {
    const t = await setup();
    t.fail(new TypeError('Failed to fetch'));
    await expect(t.upload(photo(1))).rejects.toThrow();
    const [failed] = t.uploads();
    expect(failed).toMatchObject({ id: photoId(1), status: 'error', refusal: null });
    t.fail(null);
    dismissMealPhotoUpload(t.queryClient, failed!.id);
    await t.upload(failed!.variables);
    expect(t.cached()).toHaveLength(1);
    expect(t.uploads()).toEqual([]);
  });

  it('says when sending it again cannot help', async () => {
    const t = await setup();
    for (const n of [1, 2, 3]) await t.upload(photo(n));
    await expect(t.upload(photo(4))).rejects.toBeInstanceOf(ApiError);
    expect(t.uploads()).toMatchObject([{ status: 'error', refusal: 'meal_photos_full' }]);
  });

  it('removes one and all of them', async () => {
    const t = await setup();
    for (const n of [1, 2, 3]) await t.upload(photo(n));
    const remove = deleteMealPhotoMutationOptions(t.api, t.queryClient);
    await new MutationObserver(t.queryClient, remove).mutate(photoId(2));
    expect(t.cached().map((p) => p.id)).toEqual([photoId(1), photoId(3)]);
    const removeAll = deleteAllMealPhotosMutationOptions(t.api, t.queryClient);
    await new MutationObserver(t.queryClient, removeAll).mutate();
    expect(t.cached()).toEqual([]);
    expect((await t.api.getMealPhotoSettings()).count).toBe(0);
  });

  it('moves the switch at once and puts it back when it fails (AC1, AC11)', async () => {
    const t = await setup();
    const options = mealPhotoSettingsMutationOptions(t.api, t.queryClient);
    await new MutationObserver(t.queryClient, options).mutate(true);
    expect(t.settings()).toEqual({ enabled: true, count: 0 });
    const broken = mealPhotoSettingsMutationOptions(
      { ...t.api, setMealPhotoSettings: () => Promise.reject(new TypeError('offline')) },
      t.queryClient,
    );
    await expect(new MutationObserver(t.queryClient, broken).mutate(false)).rejects.toThrow();
    expect(t.settings()?.enabled).toBe(true);
  });

  it('asks for the photos again when a food goes to another meal (AC9)', async () => {
    const t = await setup();
    registerFoodMutations(t.queryClient, t.api);
    t.queryClient.setQueryData(foodKeys.log, []);
    const eat = (mealType: MealType, minute: number) => {
      const recordedAt = `${ONBOARDED}T10:0${minute}:00.000Z`;
      const id = 'b0000000-0000-4000-8000-000000000001';
      const values = { proteinG: null, carbsG: null, fatG: null };
      const base = { label: 'Lentejas', inputMethod: 'quick_add' as const, mealType, recordedAt };
      const variables: SaveMealItemVariables = {
        id,
        request: {
          kind: 'quick_add',
          kcal: 300,
          ...values,
          ...base,
          localDate: ONBOARDED,
          today: ONBOARDED,
          locale: 'es',
        },
        preview: {
          id,
          ...base,
          localDate: ONBOARDED,
          foodId: null,
          servingId: null,
          servings: null,
          servingLabel: null,
          grams: null,
          unit: 'g',
          nutrients: { kcal: 300, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null },
          plannedItemId: null,
        },
      };
      return new MutationObserver<unknown, unknown, SaveMealItemVariables>(t.queryClient, {
        mutationKey: foodKeys.saveItem,
      }).mutate(variables);
    };
    const stale = () => t.queryClient.getQueryState(mealPhotoKeys.range(RANGE))!.isInvalidated;
    await eat('lunch', 1);
    await t.upload(photo(1));
    expect(stale()).toBe(false);
    await eat('dinner', 2);
    expect(stale()).toBe(true);
    const { photos } = await t.api.listMealPhotos(RANGE);
    expect(photos.map((p) => p.mealType)).toEqual(['dinner']);
  });
});

describe('the photos in the mock backend', () => {
  it('has none with ed_soft_stop, and still counts and deletes the ones from before (AC12)', async () => {
    const t = await setup();
    await t.upload(photo(1));
    t.h.seed((record) => void (record.profile!.safetyFlags = ['ed_soft_stop']));
    const api = t.h.api();
    expect((await api.listMealPhotos(RANGE)).photos).toEqual([]);
    await expect(api.saveMealPhoto(photoId(2), photo(2))).rejects.toMatchObject({
      code: 'photos_unavailable',
    });
    expect((await api.getMealPhotoSettings()).count).toBe(1);
    await api.deleteAllMealPhotos();
    expect((await api.getMealPhotoSettings()).count).toBe(0);
  });

  it('refuses what is not a JPEG', async () => {
    const t = await setup();
    const upload = { ...photo(1), image: { mediaType: 'image/jpeg' as const, data: 'iVBORw==' } };
    await expect(t.api.saveMealPhoto(photoId(1), upload)).rejects.toMatchObject({
      code: 'validation_error',
    });
  });
});
