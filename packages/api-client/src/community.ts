/**
 * Community recipes (spec 026): the alias, a recipe's publication, the lists of community recipes,
 * dishes and saved ones, a recipe's screen, the stars, the reports and the copies. Every write needs a
 * connection: never paused, queued or retried (the screens disable them offline), but "Guardar", which
 * is the favourite of spec 005 and is queued with the food log (AC8). The lists and recipes stay in the
 * offline cache, so the saved ones open without a connection.
 */
import type {
  AliasResponse,
  CommunityListResponse,
  DishWithRatingResponse,
  Locale,
  OwnRecipeResponse,
  Publication,
  PublicationRequest,
  RatingSummary,
  ReportRequest,
} from '@pt/contracts';
import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  skipToken,
  type QueryClient,
} from '@tanstack/react-query';
import { isApiError, type ApiClient, type CommunityListFilters } from './client';
import {
  communityKeys,
  updateCommunityLists,
  updateCommunityRecipe,
  type RecipePublicationState,
} from './community-cache';
import { foodKeys } from './foods';
import { isRejected } from './weights';

export {
  communityKeys,
  markSavedInCommunity,
  type RecipePublicationState,
} from './community-cache';

/** Refusals (4xx) are not retried; a lost connection or a 5xx twice. */
const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

/** The writes need a connection: never paused and replayed later, never retried. */
const online = { networkMode: 'always', retry: false } as const;

/** A publication's state read again within this time is not fetched again. */
const PUBLICATION_STALE_MS = 30_000;

// ── Reads ─────────────────────────────────────────────────────────────────────────────────────────

/** `GET /me/alias` (D3): Profile and the "Publicar" sheet. */
export function aliasQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: communityKeys.alias, queryFn: () => api.alias(), retry });
}

/**
 * One list (AC5–AC7): pages of 20 for these filters. A change of filters keeps the previous results on
 * screen until the new ones arrive, so the count updates without a blank list (AC6).
 */
export function communityListQueryOptions(api: ApiClient, filters: CommunityListFilters) {
  return infiniteQueryOptions({
    queryKey: communityKeys.list(filters),
    queryFn: ({ pageParam }) => api.communityRecipes(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last: CommunityListResponse) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    retry,
  });
}

/** The cards of every page fetched, in order. */
export function communityCards(pages: readonly CommunityListResponse[] | undefined) {
  return (pages ?? []).flatMap((page) => page.recipes);
}

/** A community recipe's screen (AC8); null id: none. A 404 is the "No disponible" state. */
export function communityRecipeQueryOptions(api: ApiClient, id: string | null, locale: Locale) {
  return queryOptions({
    queryKey: communityKeys.recipe(id ?? '', locale),
    queryFn: id ? () => api.communityRecipe(id, locale) : skipToken,
    retry,
  });
}

/**
 * The publication of one of the user's recipes and the recipe it copies (AC3, AC13, D6), also set by
 * the recipe's own query (`recipeQueryOptions`) from the same answer.
 */
export function recipePublicationQueryOptions(api: ApiClient, id: string | null, locale: Locale) {
  return queryOptions({
    queryKey: communityKeys.publication(id ?? ''),
    queryFn: id
      ? async () => {
          const { publication, basedOn } = await api.ownRecipe(id, locale);
          const state: RecipePublicationState = { publication, basedOn };
          return state;
        }
      : skipToken,
    staleTime: PUBLICATION_STALE_MS,
    retry,
  });
}

/** A dish's stars and saves for its screen (AC9, D8); null id: none. */
export function dishRatingQueryOptions(api: ApiClient, id: string | null, locale: Locale) {
  return queryOptions({
    queryKey: communityKeys.dishRating(id ?? ''),
    queryFn: id
      ? async () => {
          const { rating, saveCount } = await api.dishWithRating(id, locale);
          const summary: Pick<DishWithRatingResponse, 'rating' | 'saveCount'> = {
            rating,
            saveCount,
          };
          return summary;
        }
      : skipToken,
    retry,
  });
}

// ── The alias and the publication ─────────────────────────────────────────────────────────────────

/** "Tu alias" (AC1, AC2): 400 `text_rejected`, 409 `alias_taken` or `alias_change_too_soon`. */
export function setAliasMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (alias: string) => api.setAlias(alias),
    onSuccess: (response: AliasResponse) => {
      queryClient.setQueryData(communityKeys.alias, response);
    },
  };
}

export interface PublishRecipeVariables {
  id: string;
  request: PublicationRequest;
}

/** The publication changed: the recipe screen shows it, the lists are fetched again. */
function setPublication(queryClient: QueryClient, id: string, publication: Publication | null) {
  queryClient.setQueryData<RecipePublicationState>(communityKeys.publication(id), (state) => ({
    publication,
    basedOn: state?.basedOn ?? null,
  }));
  void queryClient.invalidateQueries({ queryKey: communityKeys.listAll });
}

/**
 * "Publicar" (AC1, AC2, AC4): 400 `text_rejected` (fields) or `diet_mismatch`, 409 `alias_required`
 * or `not_publishable` (`fields.recipe`), 429 `daily_limit`.
 */
export function publishRecipeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, request }: PublishRecipeVariables) => api.publishRecipe(id, request),
    onSuccess: (publication: Publication | null, { id }: PublishRecipeVariables) => {
      setPublication(queryClient, id, publication);
      void queryClient.invalidateQueries({ queryKey: [...communityKeys.recipeAll, id] });
    },
    onError: async (error: unknown) => {
      // The device thought it had an alias: read it again, so the sheet asks for one.
      if (isApiError(error, 'alias_required')) {
        await queryClient.invalidateQueries({ queryKey: communityKeys.alias });
      }
    },
  };
}

/** "Retirar de la comunidad" (AC3): gone at once from the community; it stays a recipe of the user. */
export function withdrawRecipeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (id: string) => api.withdrawRecipe(id),
    onSuccess: (_: void, id: string) => {
      setPublication(queryClient, id, null);
      queryClient.removeQueries({ queryKey: [...communityKeys.recipeAll, id] });
    },
    onError: async (error: unknown, id: string) => {
      // Already withdrawn on another device.
      if (isApiError(error, 'not_found')) {
        await queryClient.invalidateQueries({ queryKey: communityKeys.publication(id) });
      }
    },
  };
}

// ── Stars, reports, copies ────────────────────────────────────────────────────────────────────────

export interface RateVariables {
  target: { kind: 'recipe' | 'dish'; id: string };
  /** 1–5, or null for "Quitar mi valoración". */
  stars: number | null;
}

/**
 * The stars (AC9): the screen shows the new mean and count; the lists are fetched again, whose order
 * may change. 400 `own_recipe`, 404, 429 `daily_limit`.
 */
export function rateMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ target, stars }: RateVariables) =>
      target.kind === 'recipe' ? api.rateRecipe(target.id, stars) : api.rateDish(target.id, stars),
    onSuccess: (rating: RatingSummary, { target }: RateVariables) => {
      if (target.kind === 'recipe') {
        updateCommunityRecipe(queryClient, target.id, (recipe) => ({ ...recipe, rating }));
      } else {
        queryClient.setQueryData<Pick<DishWithRatingResponse, 'rating' | 'saveCount'>>(
          communityKeys.dishRating(target.id),
          (current) => (current ? { ...current, rating } : current),
        );
      }
      const { mean, count } = rating;
      updateCommunityLists(queryClient, (page) => ({
        ...page,
        recipes: page.recipes.map((card) =>
          card.availability === 'available' && card.id === target.id
            ? { ...card, rating: { mean, count } }
            : card,
        ),
      }));
      void queryClient.invalidateQueries({ queryKey: communityKeys.listAll });
    },
  };
}

export interface ReportRecipeVariables {
  id: string;
  request: ReportRequest;
}

/** The recipe is hidden for its reporter at once (AC11), and "Denunciar" is not offered again. */
function hideReported(queryClient: QueryClient, id: string) {
  updateCommunityRecipe(queryClient, id, (recipe) => ({ ...recipe, reported: true }));
  updateCommunityLists(queryClient, (page) => {
    const recipes = page.recipes.filter(
      (card) =>
        card.availability === 'unavailable' || card.id !== id || card.source !== 'community',
    );
    const removed = page.recipes.length - recipes.length;
    return { ...page, recipes, total: Math.max(0, page.total - removed) };
  });
}

/** "Denunciar" (AC11): 409 `already_reported` (hidden as well), 429 `daily_limit`. */
export function reportRecipeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, request }: ReportRecipeVariables) => api.reportRecipe(id, request),
    onSuccess: (_: void, { id }: ReportRecipeVariables) => hideReported(queryClient, id),
    onError: (error: unknown, { id }: ReportRecipeVariables) => {
      if (isApiError(error, 'already_reported')) hideReported(queryClient, id);
    },
  };
}

export interface CopyRecipeVariables {
  /** The community recipe. */
  id: string;
  /** The copy's id, made on the device: the same id again answers the same copy. */
  newId: string;
  locale: Locale;
}

/** "Hacer una copia" (D6): the copy opens among the user's recipes. 400 `food_limit_reached`. */
export function copyRecipeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, newId, locale }: CopyRecipeVariables) => api.copyRecipe(id, newId, locale),
    onSuccess: async (response: OwnRecipeResponse, { newId, locale }: CopyRecipeVariables) => {
      queryClient.setQueryData(foodKeys.recipe(newId, locale), response.recipe);
      queryClient.setQueryData<RecipePublicationState>(communityKeys.publication(newId), {
        publication: response.publication,
        basedOn: response.basedOn,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: foodKeys.customFoodsAll }),
        queryClient.invalidateQueries({ queryKey: foodKeys.searchAll }),
      ]);
    },
  };
}

/** A community recipe that is no longer there for the user: withdrawn, in review or removed (AC3). */
export function isCommunityRecipeGone(error: unknown): boolean {
  return isApiError(error, 'not_found');
}
