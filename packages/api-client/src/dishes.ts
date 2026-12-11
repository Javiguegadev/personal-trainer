/**
 * The dish catalog (spec 025): the whole list in the user's language, kept in the offline cache so the
 * free plan is built on the device without a connection (AC5), and one dish for its screen (AC3), read
 * from that list when the device has it.
 */
import type { Dish, DishListResponse, DishVariant, Locale } from '@pt/contracts';
import { queryOptions, skipToken, type QueryClient } from '@tanstack/react-query';
import type { ApiClient } from './client';
import { isRejected } from './weights';

export const dishKeys = {
  /** Prefix of the lists of every locale. */
  listAll: ['dishes'] as const,
  list: (locale: Locale) => ['dishes', locale] as const,
  /** Prefix of every single dish of every locale. */
  dishAll: ['dish'] as const,
  dish: (id: string, locale: Locale) => ['dish', id, locale] as const,
};

/** The dishes change only when the importer runs: the list is fetched again at most this often. */
export const DISHES_STALE_MS = 12 * 60 * 60 * 1000;

const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

/**
 * The lists of the other locales leave the cache: the list weighs about 460 KB, and the offline cache
 * keeps one language (the user's).
 */
export function dropOtherDishLists(queryClient: QueryClient, locale: Locale): void {
  queryClient.removeQueries({
    queryKey: dishKeys.listAll,
    predicate: (query) => query.queryKey[1] !== locale,
  });
  queryClient.removeQueries({
    queryKey: dishKeys.dishAll,
    predicate: (query) => query.queryKey[2] !== locale,
  });
}

/** `GET /dishes`: the whole catalog in one language, kept offline. */
export function dishesQueryOptions(api: ApiClient, locale: Locale) {
  return queryOptions({
    queryKey: dishKeys.list(locale),
    queryFn: async ({ client }): Promise<DishListResponse> => {
      const list = await api.listDishes(locale);
      dropOtherDishLists(client, locale);
      return list;
    },
    retry,
    staleTime: DISHES_STALE_MS,
  });
}

/** The cached list's dish, so a dish opens at once and offline once the list was fetched. */
export function cachedDish(
  queryClient: QueryClient,
  id: string,
  locale: Locale,
): { dish: Dish; updatedAt: number } | null {
  const list = queryClient.getQueryState<DishListResponse>(dishKeys.list(locale));
  const dish = list?.data?.dishes.find((d) => d.id === id);
  return dish && list ? { dish, updatedAt: list.dataUpdatedAt } : null;
}

/**
 * `GET /dishes/:id` (AC3), started from the cached list when it has the dish. `null` while there is
 * no id (disabled).
 */
export function dishQueryOptions(
  api: ApiClient,
  queryClient: QueryClient,
  id: string | null,
  locale: Locale,
) {
  const cached = id ? cachedDish(queryClient, id, locale) : null;
  return queryOptions({
    queryKey: dishKeys.dish(id ?? '', locale),
    queryFn: id ? () => api.getDish(id, locale) : skipToken,
    retry,
    staleTime: DISHES_STALE_MS,
    ...(cached ? { initialData: cached.dish, initialDataUpdatedAt: cached.updatedAt } : {}),
  });
}

/** A dish variant's food: its dish and variant (AC2: a search result opens its dish). */
export interface DishOfFood {
  dish: Dish;
  variant: DishVariant;
}

/** Each variant's food id with its dish and variant. */
export function dishesByFood(dishes: readonly Dish[]): ReadonlyMap<string, DishOfFood> {
  return new Map(
    dishes.flatMap((dish) =>
      dish.variants.map((v) => [v.food.id, { dish, variant: v.variant }] as const),
    ),
  );
}
