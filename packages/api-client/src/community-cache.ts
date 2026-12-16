/**
 * The community's query keys and the cache changes other modules make (spec 026), apart from
 * `community.ts` so the food log's mutations can use them without importing it.
 */
import type { CommunityListResponse, CommunityRecipe, Locale, Publication } from '@pt/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { CommunityListFilters } from './client';
import { communityKey } from './keys';

export const communityKeys = {
  all: communityKey,
  /** `GET /me/alias`. */
  alias: [...communityKey, 'alias'] as const,
  /** Prefix of every list (each set of filters is one infinite query). */
  listAll: [...communityKey, 'list'] as const,
  list: (filters: CommunityListFilters) => [...communityKey, 'list', filters] as const,
  /** Prefix of every community recipe of every locale. */
  recipeAll: [...communityKey, 'recipe'] as const,
  recipe: (id: string, locale: Locale) => [...communityKey, 'recipe', id, locale] as const,
  /** One of the user's recipes: its publication and the recipe it copies (D11). */
  publication: (id: string) => [...communityKey, 'publication', id] as const,
  /** A dish's stars and saves (D8). */
  dishRating: (id: string) => [...communityKey, 'dish-rating', id] as const,
};

/** What the recipe screen shows of the community (AC3, AC13, D6). */
export interface RecipePublicationState {
  publication: Publication | null;
  basedOn: { alias: string } | null;
}

/** Every cached list page, changed card by card. */
export function updateCommunityLists(
  queryClient: QueryClient,
  change: (page: CommunityListResponse) => CommunityListResponse,
): void {
  queryClient.setQueriesData<InfiniteData<CommunityListResponse, number>>(
    { queryKey: communityKeys.listAll },
    (data) => (data ? { ...data, pages: data.pages.map(change) } : data),
  );
}

/** Every cached community recipe of this id, in every locale. */
export function updateCommunityRecipe(
  queryClient: QueryClient,
  id: string,
  change: (recipe: CommunityRecipe) => CommunityRecipe,
): void {
  queryClient.setQueriesData<CommunityRecipe>(
    { queryKey: [...communityKeys.recipeAll, id] },
    (recipe) => (recipe ? change(recipe) : recipe),
  );
}

/**
 * "Guardar" is the favourite of spec 005 (AC8): the cards and screens of the saved food show it at
 * once, offline too; the lists are fetched again once the write is sent.
 */
export function markSavedInCommunity(
  queryClient: QueryClient,
  foodId: string,
  saved: boolean,
): void {
  const counted = (count: number, was: boolean) =>
    was === saved ? count : Math.max(0, count + (saved ? 1 : -1));
  updateCommunityLists(queryClient, (page) => ({
    ...page,
    recipes: page.recipes.map((card) =>
      card.availability === 'available' && card.foodId === foodId
        ? { ...card, saved, saveCount: counted(card.saveCount, card.saved) }
        : card,
    ),
  }));
  queryClient.setQueriesData<CommunityRecipe>({ queryKey: communityKeys.recipeAll }, (recipe) =>
    recipe && recipe.food.id === foodId
      ? { ...recipe, saved, saveCount: counted(recipe.saveCount, recipe.saved) }
      : recipe,
  );
  if (saved) return;
  // A "No disponible" card leaves "Guardadas" (D16).
  const gone = (card: CommunityListResponse['recipes'][number]) =>
    card.availability === 'unavailable' && card.foodId === foodId;
  queryClient.setQueriesData<InfiniteData<CommunityListResponse, number>>(
    { queryKey: communityKeys.listAll },
    (data) =>
      data?.pages.some((page) => page.recipes.some(gone))
        ? {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              recipes: page.recipes.filter((card) => !gone(card)),
              total: Math.max(0, page.total - 1),
            })),
          }
        : data,
  );
}
