/**
 * Food search and food log (spec 005): one cached list of the last days, optimistic writes, and mutation
 * defaults registered by key so a write queued offline is sent after the app was closed and opened again
 * (AC19–AC21, the spec 003 pattern). Spec 006 adds the user's own foods (same queue, so a new food is
 * sent before its first item) and the lookup of a barcode.
 */
import {
  FOOD_LOG_LIMITS,
  type CustomFoodUpsertRequest,
  type Food,
  type Locale,
  type MealItem,
  type MealItemSaveResponse,
  type MealItemUpsertRequest,
  type RecentFood,
  type Recipe,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { addDays, customFoodAsFood, mealItemFromRequest, recipeInLocale } from '@pt/core';
import { keepPreviousData, queryOptions, skipToken, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import {
  communityKeys,
  markSavedInCommunity,
  type RecipePublicationState,
} from './community-cache';
import { challengesKey, communityKey, reviewKey, waterKey, mealPhotosKey } from './keys';
import { cachedWeekMealItem, cancelWeekLogs, invalidateWeekLogs, setWeekMealItem } from './week';
import { isRejected } from './weights';

/**
 * Days of the cached log: today and the 6 days before (the day selector, AC15), plus the day before the
 * oldest, so "Repetir lo de ayer" works on every selectable day (AC13).
 */
export const FOOD_LOG_DAYS = 8;

export const foodKeys = {
  /** The items of the last `FOOD_LOG_DAYS` days. One list for every screen, so optimistic writes hit it. */
  log: ['food-log'] as const,
  /** Prefix of every search: its results change when the user creates or deletes a food. */
  searchAll: ['food-search'] as const,
  search: (q: string, locale: Locale) => ['food-search', locale, q] as const,
  /** Prefix of every single food of every locale. */
  foodAll: ['food'] as const,
  food: (foodId: string, locale: Locale) => ['food', foodId, locale] as const,
  sources: (locale: Locale) => ['food-sources', locale] as const,
  /** Prefix of the recents of every locale. */
  recentsAll: ['food-recents'] as const,
  recents: (locale: Locale) => ['food-recents', locale] as const,
  /** Prefix of the favourites of every locale. */
  favouritesAll: ['food-favourites'] as const,
  favourites: (locale: Locale) => ['food-favourites', locale] as const,
  /** Prefix of the user's own foods of every locale (spec 006). */
  customFoodsAll: ['food-custom'] as const,
  customFoods: (locale: Locale) => ['food-custom', locale] as const,
  /** Prefix of every recipe of every locale (spec 020). */
  recipeAll: ['food-recipe'] as const,
  recipe: (id: string, locale: Locale) => ['food-recipe', id, locale] as const,
  barcode: (barcode: string, locale: Locale) => ['food-barcode', barcode, locale] as const,
  /** The last write the API rejected, until the user dismisses it (AC21). */
  rejected: ['food-log-rejected'] as const,
  /** Prefix of every food-log mutation (items and favourites). */
  mutations: ['food-log'] as const,
  saveItem: ['food-log', 'save'] as const,
  deleteItem: ['food-log', 'delete'] as const,
  favourite: ['food-log', 'favourite'] as const,
  saveFood: ['food-log', 'food-save'] as const,
  deleteFood: ['food-log', 'food-delete'] as const,
  saveRecipe: ['food-log', 'recipe-save'] as const,
};

export interface SaveMealItemVariables {
  /** Client-generated item id. */
  id: string;
  request: MealItemUpsertRequest;
  /** The item as the log shows it until the API answers. */
  preview: MealItem;
}

export interface DeleteMealItemVariables {
  id: string;
  /** Device time of the delete (AC20). */
  recordedAt: string;
}

/**
 * Save or remove a favourite. Removing needs only the food's id: a saved recipe no longer in the
 * community has no food to show (spec 026 D16).
 */
export type FavouriteFoodVariables =
  | {
      food: Food;
      favourite: boolean;
      /** Locale of the favourites list the food is added to. */
      locale: Locale;
    }
  | { food: { id: string }; favourite: false; locale: Locale };

export interface SaveCustomFoodVariables {
  /** Client-generated food id. */
  id: string;
  request: CustomFoodUpsertRequest;
}

export interface DeleteCustomFoodVariables {
  food: Food;
}

export interface SaveRecipeVariables {
  /** Client-generated recipe id. */
  id: string;
  request: RecipeUpsertRequest;
  /**
   * The recipe as the app shows it until the API answers, computed by `@pt/core` from the foods the
   * device holds (`buildRecipe`, `recipeAsFood`), in the request's locale (spec 020 AC18).
   */
  preview: Recipe;
}

/** A write the API refused: the optimistic change was undone (AC21). */
export interface RejectedFoodWrite {
  /** The item id, or the food id of a favourite. */
  id: string;
  /** `errors.<code>` in i18n. */
  code: string;
  fields: Readonly<Record<string, string>>;
}

/**
 * The variables of a new or changed item: the preview is computed by `@pt/core` the same way the API
 * computes the stored snapshot (AC9). `food` is the catalog food of a `food` request.
 */
export function saveItemVariables(
  id: string,
  request: MealItemUpsertRequest,
  food: Food | null,
): SaveMealItemVariables {
  const preview = mealItemFromRequest(id, request, food);
  if ('error' in preview) throw new Error(`saveItemVariables: ${preview.error}`);
  return { id, request, preview };
}

const byDayAndTime = (a: MealItem, b: MealItem) =>
  a.localDate.localeCompare(b.localDate) || a.recordedAt.localeCompare(b.recordedAt);

/** The list with the item `id` replaced by `item`, or removed when it is null. */
export function withMealItem(
  items: readonly MealItem[],
  id: string,
  item: MealItem | null,
): MealItem[] {
  const others = items.filter((i) => i.id !== id);
  return item ? [...others, item].sort(byDayAndTime) : others;
}

/** The favourites with `food` added first, or removed. */
export function withFavourite(foods: readonly Food[], food: Food, favourite: boolean): Food[] {
  const others = foods.filter((f) => f.id !== food.id);
  return favourite ? [food, ...others] : others;
}

const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

export function foodLogQueryOptions(api: ApiClient, today: string) {
  return queryOptions({
    queryKey: foodKeys.log,
    queryFn: async () =>
      (await api.listFoodLog({ from: addDays(today, -(FOOD_LOG_DAYS - 1)), to: today })).items,
    retry,
  });
}

/** Disabled below 2 characters. Results stay on screen while the next query loads. */
export function foodSearchQueryOptions(api: ApiClient, q: string, locale: Locale) {
  const query = q.trim();
  return queryOptions({
    queryKey: foodKeys.search(query, locale),
    queryFn:
      query.length >= FOOD_LOG_LIMITS.searchMinLength
        ? async () => (await api.searchFoods(query, locale)).foods
        : skipToken,
    retry,
    // The catalog changes only when the importer runs.
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });
}

/** One catalog food, to edit a logged portion (AC11). `null` while there is none (disabled). */
export function foodQueryOptions(api: ApiClient, foodId: string | null, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.food(foodId ?? '', locale),
    queryFn: foodId ? () => api.getFood(foodId, locale) : skipToken,
    retry,
    staleTime: 60 * 60 * 1000,
  });
}

export function foodSourcesQueryOptions(api: ApiClient, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.sources(locale),
    queryFn: async () => (await api.foodSources(locale)).sources,
    retry,
    staleTime: 60 * 60 * 1000,
  });
}

export function recentFoodsQueryOptions(api: ApiClient, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.recents(locale),
    queryFn: async () => (await api.recentFoods(locale)).recents,
    retry,
  });
}

export function favouriteFoodsQueryOptions(api: ApiClient, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.favourites(locale),
    queryFn: async () => (await api.favouriteFoods(locale)).foods,
    retry,
  });
}

export function customFoodsQueryOptions(api: ApiClient, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.customFoods(locale),
    queryFn: async () => (await api.customFoods(locale)).foods,
    retry,
  });
}

/**
 * A recipe with its ingredients, to edit it (spec 020 AC16, AC17). Kept in the offline cache like the
 * user's own foods, so a recipe opened once can be edited without a connection (AC18). The same
 * answer holds its community publication, kept apart for the recipe screen (spec 026 D11).
 */
export function recipeQueryOptions(api: ApiClient, id: string | null, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.recipe(id ?? '', locale),
    queryFn: id
      ? // No return type here: Babel reads `(…): T =>` in a conditional as its `:` (Metro fails).
        async ({ client }) => {
          const { recipe, publication, basedOn } = await api.ownRecipe(id, locale);
          client.setQueryData<RecipePublicationState>(communityKeys.publication(id), {
            publication,
            basedOn,
          });
          return recipe;
        }
      : skipToken,
    retry,
  });
}

/**
 * The food of a scanned barcode (spec 006 AC3). Fetched on demand with `queryClient.fetchQuery`: a
 * "not found" is an answer, not a failure to retry, and the same code is not asked twice in a row.
 */
export function foodByBarcodeQueryOptions(api: ApiClient, barcode: string, locale: Locale) {
  return queryOptions({
    queryKey: foodKeys.barcode(barcode, locale),
    queryFn: () => api.foodByBarcode(barcode, locale),
    retry: false,
    staleTime: 5 * 60 * 1000,
    // An error is never served from the cache: "Reintentar" asks again.
    gcTime: 5 * 60 * 1000,
  });
}

/**
 * A food with that barcode among those the device already holds: the user's own foods, the recents and
 * the favourites. It is what a scan can find without a connection (spec 006 AC8).
 */
export function cachedFoodByBarcode(
  queryClient: QueryClient,
  barcode: string,
  locale: Locale,
): Food | null {
  const own = queryClient.getQueryData<Food[]>(foodKeys.customFoods(locale)) ?? [];
  const recents = queryClient.getQueryData<RecentFood[]>(foodKeys.recents(locale)) ?? [];
  const favourites = queryClient.getQueryData<Food[]>(foodKeys.favourites(locale)) ?? [];
  // The user's own food first, as the API does (AC3).
  const foods = [...own, ...recents.map((r) => r.food), ...favourites];
  return foods.find((food) => food.barcode === barcode) ?? null;
}

function rejection(id: string, error: unknown): RejectedFoodWrite {
  return {
    id,
    code: isApiError(error) ? error.code : 'internal_error',
    fields: isApiError(error) ? error.fields : {},
  };
}

/**
 * Registers the food-log mutations on the query client. Call it once, before any persisted mutation is
 * resumed: a mutation restored from storage finds its function through its key.
 */
export function registerFoodMutations(queryClient: QueryClient, api: ApiClient): void {
  const setItem = (id: string, item: MealItem | null) => {
    queryClient.setQueryData<MealItem[]>(foodKeys.log, (items = []) =>
      withMealItem(items, id, item),
    );
    // The week view and the day screens of older days (spec 010 AC11, AC12).
    setWeekMealItem(queryClient, id, item);
  };

  const queue = {
    // One write at a time, in the order they were made (a delete after its add, an undo after its delete).
    scope: { id: 'food-log' },
    retry: (_failureCount: number, error: unknown) => !isRejected(error),
    retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
  };

  /** With more writes queued, a refetch now would drop their optimistic changes for a moment. */
  const lastInQueue = () => queryClient.isMutating({ mutationKey: foodKeys.mutations }) <= 1;

  const onItemMutate = async (id: string, item: MealItem | null) => {
    // A list request in flight would overwrite the optimistic item with older data.
    await Promise.all([
      queryClient.cancelQueries({ queryKey: foodKeys.log }),
      cancelWeekLogs(queryClient),
    ]);
    const previous =
      queryClient.getQueryData<MealItem[]>(foodKeys.log)?.find((i) => i.id === id) ??
      cachedWeekMealItem(queryClient, id);
    setItem(id, item);
    queryClient.setQueryData(foodKeys.rejected, null);
    const moved =
      !!previous &&
      !!item &&
      (previous.localDate !== item.localDate || previous.mealType !== item.mealType);
    return { previous, moved };
  };

  const itemShared = {
    ...queue,
    onError: (
      error: unknown,
      variables: { id: string },
      context: { previous: MealItem | null } | undefined,
    ) => {
      // Only a refusal gets here (the rest is retried): undo the optimistic change and say why.
      setItem(variables.id, context?.previous ?? null);
      queryClient.setQueryData(foodKeys.rejected, rejection(variables.id, error));
    },
    onSuccess: (data: MealItemSaveResponse, variables: { id: string }) => {
      // The stored item can differ from the one sent: a later write from another device wins (AC20).
      setItem(variables.id, data.item);
    },
    onSettled: async (
      _data: unknown,
      _error: unknown,
      _variables: unknown,
      context: { moved: boolean } | undefined,
    ) => {
      // The photos of a meal go with its last food (spec 043 AC9).
      if (context?.moved) void queryClient.invalidateQueries({ queryKey: mealPhotosKey });
      if (!lastInQueue()) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: foodKeys.log }),
        queryClient.invalidateQueries({ queryKey: foodKeys.recentsAll }),
        invalidateWeekLogs(queryClient),
        // A logged day can start or extend the streak (spec 014 AC9).
        queryClient.invalidateQueries({ queryKey: reviewKey }),
        // A drink in ml counts as water (spec 023 AC6).
        queryClient.invalidateQueries({ queryKey: waterKey }),
      ]);
    },
  };

  queryClient.setMutationDefaults(foodKeys.saveItem, {
    ...itemShared,
    mutationFn: ({ id, request }: SaveMealItemVariables) => api.saveMealItem(id, request),
    onMutate: ({ id, preview }: SaveMealItemVariables) => onItemMutate(id, preview),
  });

  queryClient.setMutationDefaults(foodKeys.deleteItem, {
    ...itemShared,
    mutationFn: ({ id, recordedAt }: DeleteMealItemVariables) =>
      api.deleteMealItem(id, { recordedAt }),
    onMutate: ({ id }: DeleteMealItemVariables) => onItemMutate(id, null),
  });

  queryClient.setMutationDefaults(foodKeys.favourite, {
    ...queue,
    mutationFn: ({ food, favourite }: FavouriteFoodVariables) =>
      api.setFavouriteFood(food.id, favourite),
    onMutate: async ({ food, favourite, locale }: FavouriteFoodVariables) => {
      await queryClient.cancelQueries({ queryKey: foodKeys.favouritesAll });
      const previous = queryClient.getQueriesData<Food[]>({ queryKey: foodKeys.favouritesAll });
      // The food is added to the list of its locale; the other locales are refetched afterwards.
      queryClient.setQueryData<Food[]>(foodKeys.favourites(locale), (foods = []) =>
        favourite && 'name' in food
          ? withFavourite(foods, food, true)
          : foods.filter((f) => f.id !== food.id),
      );
      if (!favourite) {
        queryClient.setQueriesData<Food[]>({ queryKey: foodKeys.favouritesAll }, (foods) =>
          foods?.filter((f) => f.id !== food.id),
        );
      }
      // "Guardar" of a community recipe or a dish (spec 026 AC8).
      markSavedInCommunity(queryClient, food.id, favourite);
      queryClient.setQueryData(foodKeys.rejected, null);
      return { previous };
    },
    onError: (
      error: unknown,
      { food }: FavouriteFoodVariables,
      context: { previous: [readonly unknown[], Food[] | undefined][] } | undefined,
    ) => {
      for (const [key, foods] of context?.previous ?? []) queryClient.setQueryData(key, foods);
      queryClient.setQueryData(foodKeys.rejected, rejection(food.id, error));
    },
    onSettled: async () => {
      if (!lastInQueue()) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: foodKeys.favouritesAll }),
        // "Guardadas" and the counts of saves (spec 026 AC5, AC8).
        queryClient.invalidateQueries({ queryKey: communityKey }),
      ]);
    },
  });
}

/**
 * Registers the mutations of the user's own foods (spec 006 AC11, AC12). They share the queue of the
 * food log, so a food created without a connection is sent before the item that uses it.
 */
export function registerCustomFoodMutations(queryClient: QueryClient, api: ApiClient): void {
  type Lists = [readonly unknown[], Food[] | undefined][];
  const queue = {
    scope: { id: 'food-log' },
    retry: (_failureCount: number, error: unknown) => !isRejected(error),
    retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
  };
  const lastInQueue = () => queryClient.isMutating({ mutationKey: foodKeys.mutations }) <= 1;
  const ownLists = () => queryClient.getQueriesData<Food[]>({ queryKey: foodKeys.customFoodsAll });
  /** A custom food has one name for every locale, so every cached list gets the same change. */
  const setOwnLists = (change: (foods: Food[]) => Food[]) => {
    for (const locale of ['es', 'en'] as const) {
      queryClient.setQueryData<Food[]>(foodKeys.customFoods(locale), (foods = []) => change(foods));
    }
  };
  const restore = (lists: Lists | undefined) => {
    for (const [key, foods] of lists ?? []) queryClient.setQueryData(key, foods);
  };
  const refresh = async () => {
    if (!lastInQueue()) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: foodKeys.customFoodsAll }),
      queryClient.invalidateQueries({ queryKey: foodKeys.recipeAll }),
      queryClient.invalidateQueries({ queryKey: foodKeys.searchAll }),
      queryClient.invalidateQueries({ queryKey: foodKeys.recentsAll }),
      queryClient.invalidateQueries({ queryKey: foodKeys.favouritesAll }),
      queryClient.invalidateQueries({ queryKey: foodKeys.log }),
      // The first own recipe is an achievement (spec 036).
      queryClient.invalidateQueries({ queryKey: challengesKey }),
      // A published recipe's edit or deletion changes the community (spec 026 AC3, AC4).
      queryClient.invalidateQueries({ queryKey: communityKey }),
    ]);
  };

  queryClient.setMutationDefaults(foodKeys.saveFood, {
    ...queue,
    mutationFn: ({ id, request }: SaveCustomFoodVariables) => api.saveCustomFood(id, request),
    onMutate: async ({ id, request }: SaveCustomFoodVariables) => {
      await queryClient.cancelQueries({ queryKey: foodKeys.customFoodsAll });
      const previous = ownLists();
      const food = customFoodAsFood(id, request);
      setOwnLists((foods) => [food, ...foods.filter((f) => f.id !== id)]);
      // The portion sheet and the item sheet read one food by its id.
      for (const locale of ['es', 'en'] as const) {
        queryClient.setQueryData(foodKeys.food(id, locale), food);
      }
      queryClient.setQueryData(foodKeys.rejected, null);
      return { previous };
    },
    onError: (
      error: unknown,
      { id }: SaveCustomFoodVariables,
      context: { previous: Lists } | undefined,
    ) => {
      restore(context?.previous);
      queryClient.removeQueries({ queryKey: [...foodKeys.foodAll, id] });
      queryClient.setQueryData(foodKeys.rejected, rejection(id, error));
    },
    onSettled: refresh,
  });

  // A recipe is one of the user's own foods (spec 020 AC13, AC18): same lists, same queue, so a recipe
  // made without a connection is sent before its first item.
  queryClient.setMutationDefaults(foodKeys.saveRecipe, {
    ...queue,
    mutationFn: ({ id, request }: SaveRecipeVariables) => api.saveRecipe(id, request),
    onMutate: async ({ id, request, preview }: SaveRecipeVariables) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: foodKeys.customFoodsAll }),
        queryClient.cancelQueries({ queryKey: foodKeys.recipeAll }),
      ]);
      const previous = ownLists();
      const previousRecipe = queryClient.getQueryData<Recipe>(foodKeys.recipe(id, request.locale));
      for (const locale of ['es', 'en'] as const) {
        const food = recipeInLocale(preview.food, locale);
        queryClient.setQueryData<Food[]>(foodKeys.customFoods(locale), (foods = []) => [
          food,
          ...foods.filter((f) => f.id !== id),
        ]);
        // The portion sheet and the item sheet read one food by its id.
        queryClient.setQueryData(foodKeys.food(id, locale), food);
      }
      // The ingredients' names are in the request's locale; the other locale is asked again.
      queryClient.setQueryData(foodKeys.recipe(id, request.locale), preview);
      queryClient.removeQueries({
        queryKey: foodKeys.recipe(id, request.locale === 'es' ? 'en' : 'es'),
      });
      queryClient.setQueryData(foodKeys.rejected, null);
      return { previous, previousRecipe };
    },
    onError: (
      error: unknown,
      { id, request }: SaveRecipeVariables,
      context: { previous: Lists; previousRecipe: Recipe | undefined } | undefined,
    ) => {
      restore(context?.previous);
      if (context?.previousRecipe) {
        queryClient.setQueryData(foodKeys.recipe(id, request.locale), context.previousRecipe);
      } else {
        queryClient.removeQueries({ queryKey: [...foodKeys.recipeAll, id] });
        queryClient.removeQueries({ queryKey: [...foodKeys.foodAll, id] });
      }
      queryClient.setQueryData(foodKeys.rejected, rejection(id, error));
    },
    onSettled: refresh,
  });

  queryClient.setMutationDefaults(foodKeys.deleteFood, {
    ...queue,
    mutationFn: ({ food }: DeleteCustomFoodVariables) => api.deleteCustomFood(food.id),
    onMutate: async ({ food }: DeleteCustomFoodVariables) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: foodKeys.customFoodsAll }),
        queryClient.cancelQueries({ queryKey: foodKeys.log }),
      ]);
      const previous = ownLists();
      const previousLog = queryClient.getQueryData<MealItem[]>(foodKeys.log);
      setOwnLists((foods) => foods.filter((f) => f.id !== food.id));
      // The logged items stay with their snapshot, without the food (AC12), as the API leaves them.
      queryClient.setQueryData<MealItem[]>(foodKeys.log, (items) =>
        items?.map((i) => (i.foodId === food.id ? { ...i, foodId: null, servingId: null } : i)),
      );
      queryClient.setQueriesData<Food[]>({ queryKey: foodKeys.favouritesAll }, (foods) =>
        foods?.filter((f) => f.id !== food.id),
      );
      queryClient.setQueriesData<RecentFood[]>({ queryKey: foodKeys.recentsAll }, (recents) =>
        recents?.filter((r) => r.food.id !== food.id),
      );
      queryClient.setQueryData(foodKeys.rejected, null);
      return { previous, previousLog };
    },
    onError: (
      error: unknown,
      { food }: DeleteCustomFoodVariables,
      context: { previous: Lists; previousLog: MealItem[] | undefined } | undefined,
    ) => {
      restore(context?.previous);
      if (context?.previousLog) queryClient.setQueryData(foodKeys.log, context.previousLog);
      queryClient.setQueryData(foodKeys.rejected, rejection(food.id, error));
    },
    onSettled: refresh,
  });
}

/** Removes the notice of a rejected write once the user has seen it. */
export function dismissRejectedFoodWrite(queryClient: QueryClient): void {
  queryClient.setQueryData(foodKeys.rejected, null);
}
