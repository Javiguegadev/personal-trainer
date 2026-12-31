/**
 * The photos kept with the meals (spec 043): the ranges the food screens show, the switch with its count,
 * and the uploads. Everything that writes needs a connection: never paused or queued, so a photo is never
 * written to the device's storage (AC3). A failed upload stays in memory, to be sent again by hand.
 */
import type {
  MealPhoto,
  MealPhotoSettings,
  MealPhotosQuery,
  MealPhotosResponse,
  MealPhotoUpload,
  MealType,
} from '@pt/contracts';
import { queryOptions, type Mutation, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { mealPhotosKey } from './keys';
import { isRejected } from './weights';

const online = { networkMode: 'always', retry: false } as const;
const MINUTE_MS = 60_000;

export const mealPhotoKeys = {
  all: mealPhotosKey,
  /** Every cached range. */
  ranges: [...mealPhotosKey, 'range'] as const,
  range: ({ from, to }: MealPhotosQuery) => [...mealPhotosKey, 'range', from, to] as const,
  settings: [...mealPhotosKey, 'settings'] as const,
  upload: [...mealPhotosKey, 'upload'] as const,
};

const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

/** The links work for an hour: they are asked for again before that, and not on every visit. */
export function mealPhotosQueryOptions(api: ApiClient, range: MealPhotosQuery) {
  return queryOptions({
    queryKey: mealPhotoKeys.range(range),
    queryFn: () => api.listMealPhotos(range),
    staleTime: 30 * MINUTE_MS,
    refetchInterval: 50 * MINUTE_MS,
    retry,
  });
}

export function mealPhotoSettingsQueryOptions(api: ApiClient) {
  return queryOptions({
    queryKey: mealPhotoKeys.settings,
    queryFn: () => api.getMealPhotoSettings(),
    retry,
  });
}

/** The photos of one meal, oldest first. */
export const photosOfMeal = (
  photos: readonly MealPhoto[],
  localDate: string,
  mealType: MealType,
): MealPhoto[] => photos.filter((p) => p.localDate === localDate && p.mealType === mealType);

function editRanges(
  queryClient: QueryClient,
  edit: (photos: MealPhoto[], range: MealPhotosQuery) => MealPhoto[],
) {
  for (const [key, cached] of queryClient.getQueriesData<MealPhotosResponse>({
    queryKey: mealPhotoKeys.ranges,
  })) {
    if (!cached) continue;
    const [from, to] = key.slice(-2) as [string, string];
    queryClient.setQueryData<MealPhotosResponse>(key, {
      photos: edit(cached.photos, { from, to }),
    });
  }
}

const refetchSettings = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: mealPhotoKeys.settings });

export interface UploadMealPhotoVariables extends MealPhotoUpload {
  /** Made by the device, so sending it again keeps one photo. */
  id: string;
}

export function uploadMealPhotoMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationKey: mealPhotoKeys.upload,
    // A failed upload waits for "Reintentar" as long as the app is open.
    gcTime: Infinity,
    mutationFn: ({ id, ...upload }: UploadMealPhotoVariables) => api.saveMealPhoto(id, upload),
    onSuccess: async (photo: MealPhoto, { id }: UploadMealPhotoVariables) => {
      await queryClient.cancelQueries({ queryKey: mealPhotoKeys.ranges });
      editRanges(queryClient, (photos, { from, to }) =>
        photo.localDate >= from && photo.localDate <= to
          ? [...photos.filter((p) => p.id !== id), photo]
          : photos,
      );
      // The picture itself is not kept in memory once it is on the server.
      dismissMealPhotoUpload(queryClient, id);
      await refetchSettings(queryClient);
    },
  };
}

export interface MealPhotoUploadState {
  id: string;
  localDate: string;
  mealType: MealType;
  status: 'pending' | 'error';
  /** `errors.<code>` of a refusal, which sending it again cannot change; null: worth another try. */
  refusal: string | null;
  variables: UploadMealPhotoVariables;
}

export function mealPhotoUploadState(mutation: Mutation): MealPhotoUploadState | null {
  const { status, error } = mutation.state;
  const variables = mutation.state.variables as UploadMealPhotoVariables | undefined;
  if (!variables || (status !== 'pending' && status !== 'error')) return null;
  return {
    id: variables.id,
    localDate: variables.localDate,
    mealType: variables.mealType,
    status,
    refusal: isApiError(error) && isRejected(error) ? error.code : null,
    variables,
  };
}

/** Forgets an upload that ended, before sending it again or because the user leaves the photo out. */
export function dismissMealPhotoUpload(queryClient: QueryClient, id: string): void {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.findAll({ mutationKey: mealPhotoKeys.upload })) {
    const variables = mutation.state.variables as UploadMealPhotoVariables | undefined;
    if (variables?.id === id) cache.remove(mutation);
  }
}

/** "Quitar foto" (AC7). */
export function deleteMealPhotoMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (id: string) => api.deleteMealPhoto(id),
    onSuccess: async (_: void, id: string) => {
      await queryClient.cancelQueries({ queryKey: mealPhotoKeys.ranges });
      editRanges(queryClient, (photos) => photos.filter((p) => p.id !== id));
      await refetchSettings(queryClient);
    },
  };
}

/** "Borrar todas las fotos" (AC11). */
export function deleteAllMealPhotosMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: () => api.deleteAllMealPhotos(),
    onSuccess: async () => {
      await queryClient.cancelQueries({ queryKey: mealPhotoKeys.ranges });
      editRanges(queryClient, () => []);
      await refetchSettings(queryClient);
    },
  };
}

/** "Guardar la foto con la comida" (AC1, AC11): moves at once and goes back when it fails. */
export function mealPhotoSettingsMutationOptions(api: ApiClient, queryClient: QueryClient) {
  const set = (settings: MealPhotoSettings | undefined) =>
    queryClient.setQueryData<MealPhotoSettings>(mealPhotoKeys.settings, settings);
  return {
    ...online,
    mutationFn: (enabled: boolean) => api.setMealPhotoSettings({ enabled }),
    onMutate: async (enabled: boolean) => {
      await queryClient.cancelQueries({ queryKey: mealPhotoKeys.settings });
      const previous = queryClient.getQueryData<MealPhotoSettings>(mealPhotoKeys.settings);
      if (previous) set({ ...previous, enabled });
      return { previous };
    },
    onSuccess: (settings: MealPhotoSettings) => void set(settings),
    onError: (
      _error: unknown,
      _enabled: boolean,
      context: { previous: MealPhotoSettings | undefined } | undefined,
    ) => void set(context?.previous),
  };
}
