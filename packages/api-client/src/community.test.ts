import type {
  CommunityListResponse,
  CommunityRecipe,
  Food,
  Publication,
  PublicationRequest,
  RecipeUpsertRequest,
} from '@pt/contracts';
import {
  InfiniteQueryObserver,
  MutationObserver,
  QueryClient,
  type InfiniteData,
  type MutationOptions,
} from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient, isApiError, type CommunityListFilters } from './client';
import {
  communityCards,
  communityKeys,
  communityListQueryOptions,
  copyRecipeMutationOptions,
  publishRecipeMutationOptions,
  rateMutationOptions,
  recipePublicationQueryOptions,
  reportRecipeMutationOptions,
  setAliasMutationOptions,
  withdrawRecipeMutationOptions,
  type RecipePublicationState,
} from './community';
import { communityListSearch } from './client';
import { foodKeys, recipeQueryOptions, registerFoodMutations } from './foods';
import { MOCK_COMMUNITY_REVIEW_KEY } from './mock/community';
import { mockDishList } from './mock/dishes';
import { MOCK_CATALOG } from './mock/foods';
import { mockUserFromEmail } from './mock/identity';
import { CLIENT, OTHER_PRO, PRO, proWorld } from './test/pro-world';

const BASE = 'http://api.test';
const RECIPE = '76000000-0000-4000-8000-000000000001';
const COPY = '76000000-0000-4000-8000-0000000000c1';
const DISH = '00000000-0000-4000-b000-000000000001';
const THIRD = mockUserFromEmail('tercera@example.com');

/** Runs a mutation's options as `useMutation` would. */
function run<TData, TVariables>(
  queryClient: QueryClient,
  options: MutationOptions<TData, unknown, TVariables>,
  variables: TVariables,
): Promise<TData> {
  return new MutationObserver(queryClient, options).mutate(variables);
}

const food = (key: string) => {
  const found = MOCK_CATALOG.find((f) => f.key === key);
  if (!found) throw new Error(key);
  return found;
};

/** Eggs and semi-skimmed milk, one serving. */
const tortilla = (over: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest => ({
  name: 'Tortilla francesa',
  unit: 'g',
  servings: 1,
  totalQuantity: null,
  ingredients: [
    {
      kind: 'food',
      id: '75000000-0000-4000-8000-000000000001',
      foodId: food('d-huevo').id,
      portion: { kind: 'grams', grams: 120 },
    },
    {
      kind: 'food',
      id: '75000000-0000-4000-8000-000000000002',
      foodId: food('c-leche-semidesnatada').id,
      portion: { kind: 'grams', grams: 50 },
    },
  ],
  servingIds: {
    one: '74000000-0000-4000-8000-000000000001',
    whole: '74000000-0000-4000-8000-000000000002',
  },
  locale: 'es',
  ...over,
});

const publication = (over: Partial<PublicationRequest> = {}): PublicationRequest => ({
  description: 'Rápida',
  steps: '1. Batir\n2. Cuajar',
  mealTypes: ['dinner'],
  declaredDiet: null,
  prepMinutes: 10,
  ...over,
});

const filters = (over: Partial<CommunityListFilters> = {}): CommunityListFilters => ({
  source: 'community',
  sort: 'top_rated',
  locale: 'es',
  ...over,
});

/** The author (CLIENT) publishes the tortilla as "Lucia.Cocina"; two readers onboarded. */
async function publishedWorld() {
  const w = proWorld();
  for (const who of [OTHER_PRO, PRO, CLIENT]) {
    w.as(who);
    await w.onboard();
  }
  const api = w.as(CLIENT);
  await api.saveRecipe(RECIPE, tortilla());
  await api.setAlias('Lucia.Cocina');
  await api.publishRecipe(RECIPE, publication());
  return w;
}

describe('community client (spec 026)', () => {
  it('maps each method to its route, verb and JSON body', async () => {
    const card = {
      recipes: [],
      total: 0,
      hiddenByAllergens: 0,
      nextCursor: null,
    } satisfies CommunityListResponse;
    const rating = { rating: { mean: 4, count: 1, mine: 4 } };
    const alias = { alias: 'Ana', changedAt: null, nextChangeAt: null };
    type Api = ReturnType<typeof createApiClient>;
    const cases: {
      run: (a: Api) => Promise<unknown>;
      method: string;
      path: string;
      body?: unknown;
      res: unknown;
    }[] = [
      { run: (a) => a.alias(), method: 'GET', path: '/me/alias', res: alias },
      {
        run: (a) => a.setAlias('Ana'),
        method: 'PUT',
        path: '/me/alias',
        body: { alias: 'Ana' },
        res: alias,
      },
      {
        run: (a) => a.publishRecipe(RECIPE, publication()),
        method: 'PUT',
        path: `/me/recipes/${RECIPE}/publication`,
        body: publication(),
        res: { publication: null },
      },
      {
        run: (a) => a.withdrawRecipe(RECIPE),
        method: 'DELETE',
        path: `/me/recipes/${RECIPE}/publication`,
        res: { publication: null },
      },
      {
        run: (a) => a.communityRecipes(filters({ benefits: ['high_protein'] }), 20),
        method: 'GET',
        path: '/community/recipes?source=community&sort=top_rated&benefits=high_protein&cursor=20&locale=es',
        res: card,
      },
      {
        run: (a) => a.rateRecipe(RECIPE, 4),
        method: 'PUT',
        path: `/community/recipes/${RECIPE}/rating`,
        body: { stars: 4 },
        res: rating,
      },
      {
        run: (a) => a.rateRecipe(RECIPE, null),
        method: 'DELETE',
        path: `/community/recipes/${RECIPE}/rating`,
        res: rating,
      },
      {
        run: (a) => a.rateDish(DISH, 5),
        method: 'PUT',
        path: `/dishes/${DISH}/rating`,
        body: { stars: 5 },
        res: rating,
      },
      {
        run: (a) => a.reportRecipe(RECIPE, { reason: 'spam', note: null }),
        method: 'POST',
        path: `/community/recipes/${RECIPE}/reports`,
        body: { reason: 'spam', note: null },
        res: {},
      },
    ];
    for (const c of cases) {
      const fetchImpl = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json(c.res));
      const api = createApiClient({
        baseUrl: BASE,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      await c.run(api);
      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(String(url), c.path).toBe(`${BASE}${c.path}`);
      expect(init?.method ?? 'GET', c.path).toBe(c.method);
      if ('body' in c) expect(JSON.parse(String(init?.body)), c.path).toEqual(c.body);
      else expect(init?.body, c.path).toBeUndefined();
    }
  });

  it('writes only the filters set into the query string (AC6)', () => {
    expect(communityListSearch(filters())).toBe('source=community&sort=top_rated&locale=es');
    expect(
      communityListSearch(
        filters({
          source: 'saved',
          sort: 'newest',
          query: '  tortilla ',
          benefits: ['high_protein', 'up_to_400_kcal'],
          minStars: 4.5,
          mealType: 'dinner',
          diet: 'vegetarian',
          withAllergens: true,
          locale: 'en',
        }),
        0,
      ),
    ).toBe(
      'source=saved&sort=newest&query=tortilla&benefits=high_protein%2Cup_to_400_kcal&minStars=4.5&mealType=dinner&diet=vegetarian&withAllergens=true&locale=en',
    );
  });

  it('every write but "Guardar" needs a connection: never paused, never retried', () => {
    const w = proWorld();
    const queryClient = new QueryClient();
    for (const options of [
      setAliasMutationOptions(w.api(), queryClient),
      publishRecipeMutationOptions(w.api(), queryClient),
      withdrawRecipeMutationOptions(w.api(), queryClient),
      rateMutationOptions(w.api(), queryClient),
      reportRecipeMutationOptions(w.api(), queryClient),
      copyRecipeMutationOptions(w.api(), queryClient),
    ]) {
      expect(options).toMatchObject({ networkMode: 'always', retry: false });
    }
  });
});

describe('community cache (spec 026)', () => {
  it('reads the publication with the recipe, and shows a publish and a withdrawal (AC1, AC3)', async () => {
    const w = await publishedWorld();
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(recipeQueryOptions(w.api(), RECIPE, 'es'));
    const state = queryClient.getQueryData<RecipePublicationState>(
      communityKeys.publication(RECIPE),
    );
    expect(state).toMatchObject({ publication: { status: 'published' }, basedOn: null });

    await run(queryClient, withdrawRecipeMutationOptions(w.api(), queryClient), RECIPE);
    expect(queryClient.getQueryData(communityKeys.publication(RECIPE))).toEqual({
      publication: null,
      basedOn: null,
    });
    const published = await run(queryClient, publishRecipeMutationOptions(w.api(), queryClient), {
      id: RECIPE,
      request: publication({ description: 'Otra vez' }),
    });
    expect(published).toMatchObject({ status: 'published', description: 'Otra vez' });
    expect(
      (await queryClient.fetchQuery(recipePublicationQueryOptions(w.api(), RECIPE, 'es')))
        .publication?.description,
    ).toBe('Otra vez');
  });

  it('pages the list by 20 and keeps the count (AC5, AC6)', async () => {
    const w = await publishedWorld();
    w.as(PRO);
    const queryClient = new QueryClient();
    const observer = new InfiniteQueryObserver(
      queryClient,
      communityListQueryOptions(w.api(), filters({ source: 'dishes' })),
    );
    const first = await observer.refetch();
    const dishes = mockDishList('es').dishes.length;
    expect(first.data?.pages[0]?.total).toBe(dishes);
    expect(communityCards(first.data?.pages)).toHaveLength(Math.min(20, dishes));
    const second = await observer.fetchNextPage();
    expect(communityCards(second.data?.pages)).toHaveLength(Math.min(40, dishes));
  });

  it('marks "Guardar" on cards and screens at once, offline-safe through the favourite (AC8)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    const queryClient = new QueryClient();
    registerFoodMutations(queryClient, api);
    const list = communityListQueryOptions(api, filters());
    await queryClient.fetchInfiniteQuery(list);
    const recipe = await api.communityRecipe(RECIPE, 'es');
    queryClient.setQueryData(communityKeys.recipe(RECIPE, 'es'), recipe);

    const saving = run(
      queryClient,
      { mutationKey: foodKeys.favourite },
      { food: recipe.food as Food, favourite: true, locale: 'es' as const },
    );
    const cards = () =>
      queryClient.getQueryData<InfiniteData<CommunityListResponse>>(list.queryKey)?.pages;
    await vi.waitFor(() =>
      expect(communityCards(cards())[0]).toMatchObject({ saved: true, saveCount: 1 }),
    );
    expect(
      queryClient.getQueryData<CommunityRecipe>(communityKeys.recipe(RECIPE, 'es')),
    ).toMatchObject({ saved: true, saveCount: 1 });
    await saving;
    expect((await api.communityRecipe(RECIPE, 'es')).saved).toBe(true);
  });

  it('removes a saved recipe no longer in the community by its id, from "Guardadas" at once (D16)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    await api.setFavouriteFood(RECIPE, true);
    w.as(CLIENT);
    await w.api().withdrawRecipe(RECIPE);
    w.as(PRO);
    const queryClient = new QueryClient();
    registerFoodMutations(queryClient, api);
    const list = communityListQueryOptions(api, filters({ source: 'saved' }));
    await queryClient.fetchInfiniteQuery(list);
    const page = () =>
      queryClient.getQueryData<InfiniteData<CommunityListResponse>>(list.queryKey)?.pages[0];
    expect(page()).toMatchObject({
      recipes: [{ availability: 'unavailable', foodId: RECIPE }],
      total: 1,
    });

    const removing = run(
      queryClient,
      { mutationKey: foodKeys.favourite },
      { food: { id: RECIPE }, favourite: false, locale: 'es' as const },
    );
    await vi.waitFor(() => expect(page()).toMatchObject({ recipes: [], total: 0 }));
    await removing;
    expect((await api.communityRecipes(filters({ source: 'saved' }))).recipes).toEqual([]);
  });

  it('shows the new stars and hides a reported recipe for its reporter (AC9, AC11)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    const queryClient = new QueryClient();
    const list = communityListQueryOptions(api, filters());
    await queryClient.fetchInfiniteQuery(list);
    queryClient.setQueryData(
      communityKeys.recipe(RECIPE, 'es'),
      await api.communityRecipe(RECIPE, 'es'),
    );

    await run(queryClient, rateMutationOptions(api, queryClient), {
      target: { kind: 'recipe', id: RECIPE },
      stars: 4,
    });
    expect(
      queryClient.getQueryData<CommunityRecipe>(communityKeys.recipe(RECIPE, 'es'))?.rating,
    ).toEqual({ mean: 4, count: 1, mine: 4 });

    await run(queryClient, reportRecipeMutationOptions(api, queryClient), {
      id: RECIPE,
      request: { reason: 'spam', note: null },
    });
    const page = queryClient.getQueryData<InfiniteData<CommunityListResponse>>(list.queryKey)
      ?.pages[0];
    expect(page?.recipes).toEqual([]);
    expect(page?.total).toBe(0);
    expect(
      queryClient.getQueryData<CommunityRecipe>(communityKeys.recipe(RECIPE, 'es'))?.reported,
    ).toBe(true);
  });

  it('opens a copy among the user’s recipes, based on the author’s alias (D6)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    const queryClient = new QueryClient();
    const response = await run(queryClient, copyRecipeMutationOptions(api, queryClient), {
      id: RECIPE,
      newId: COPY,
      locale: 'es' as const,
    });
    expect(response.basedOn).toEqual({ alias: 'Lucia.Cocina' });
    expect(queryClient.getQueryData(foodKeys.recipe(COPY, 'es'))).toMatchObject({
      food: { id: COPY, name: 'Tortilla francesa' },
    });
    expect(queryClient.getQueryData(communityKeys.publication(COPY))).toEqual({
      publication: null,
      basedOn: { alias: 'Lucia.Cocina' },
    });
  });
});

describe('community mock (spec 026)', () => {
  const failsWith = async (promise: Promise<unknown>, code: string) => {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(isApiError(error) ? error.code : error, code).toBe(code);
  };

  it('asks for an alias, unique without case or accents, then publishes (AC1, AC2)', async () => {
    const w = proWorld();
    for (const who of [PRO, CLIENT]) {
      w.as(who);
      await w.onboard();
    }
    const api = w.as(CLIENT);
    await api.saveRecipe(RECIPE, tortilla());
    await failsWith(api.publishRecipe(RECIPE, publication()), 'alias_required');
    await failsWith(api.setAlias('lucia@mail.com'), 'validation_error');
    await api.setAlias('Lucía.Cocina');
    w.as(PRO);
    await failsWith(w.api().setAlias('LUCIA.cocina'), 'alias_taken');
    w.as(CLIENT);
    await failsWith(
      api.publishRecipe(RECIPE, publication({ description: 'Escríbeme a ana@mail.com' })),
      'text_rejected',
    );
    const published = (await api.publishRecipe(RECIPE, publication())) as Publication;
    expect(published).toMatchObject({ status: 'published', rating: { count: 0 } });
    expect((await api.ownRecipe(RECIPE, 'es')).publication?.status).toBe('published');
  });

  it('lists, opens, rates and saves another user’s recipe, by alias only (AC5, AC8, AC9, AC15)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    const list = await api.communityRecipes(filters());
    expect(list.recipes).toMatchObject([
      { id: RECIPE, alias: 'Lucia.Cocina', own: false, source: 'community' },
    ]);
    expect(JSON.stringify(list)).not.toContain(CLIENT.userId);
    const recipe = await api.communityRecipe(RECIPE, 'es');
    expect(recipe).toMatchObject({ alias: 'Lucia.Cocina', steps: ['Batir', 'Cuajar'] });
    expect(recipe.allergens).toEqual(expect.arrayContaining(['en:eggs', 'en:milk']));
    expect(recipe.allergensUnchecked).toBe(false);
    expect(await api.rateRecipe(RECIPE, 5)).toEqual({ mean: 5, count: 1, mine: 5 });
    w.as(CLIENT);
    await failsWith(w.api().rateRecipe(RECIPE, 5), 'own_recipe');
    // A community recipe is a food the reader can save.
    w.as(PRO);
    await api.setFavouriteFood(RECIPE, true);
    expect((await api.communityRecipes(filters({ source: 'saved' }))).recipes).toMatchObject([
      { id: RECIPE, saved: true, saveCount: 1 },
    ]);
  });

  it('sends a recipe to review at the third reporter; the review restores or removes it (AC12, AC13)', async () => {
    const w = await publishedWorld();
    w.as(PRO);
    await w.api().setFavouriteFood(RECIPE, true);
    await w.api().reportRecipe(RECIPE, { reason: 'spam', note: null });
    await failsWith(
      w.api().reportRecipe(RECIPE, { reason: 'spam', note: null }),
      'already_reported',
    );
    w.as(OTHER_PRO);
    await w.api().reportRecipe(RECIPE, { reason: 'other', note: 'Copiada' });
    expect((await w.api().communityRecipes(filters())).recipes).toEqual([]);
    // The author's own report does not count; a third reporter sends it to review.
    w.as(CLIENT);
    await failsWith(w.api().reportRecipe(RECIPE, { reason: 'spam', note: null }), 'own_recipe');
    w.as(THIRD);
    await w.onboard();
    await w.api().reportRecipe(RECIPE, { reason: 'dangerous', note: null });
    w.as(PRO);
    expect((await w.api().communityRecipes(filters({ source: 'saved' }))).recipes).toMatchObject([
      { availability: 'unavailable', id: RECIPE },
    ]);
    w.as(CLIENT);
    expect((await w.api().ownRecipe(RECIPE, 'es')).publication?.status).toBe('in_review');

    w.storage.setItem(
      MOCK_COMMUNITY_REVIEW_KEY,
      JSON.stringify({ reviews: [{ recipeId: RECIPE, action: 'remove', reason: 'Publicidad' }] }),
    );
    expect((await w.api().ownRecipe(RECIPE, 'es')).publication).toMatchObject({
      status: 'removed',
      removedReason: 'Publicidad',
    });
    await failsWith(w.api().publishRecipe(RECIPE, publication()), 'not_publishable');
    const again = await w.api().publishRecipe(RECIPE, publication({ steps: '1. Batir bien' }));
    expect(again?.status).toBe('in_review');
    w.as(PRO);
    expect((await w.api().communityRecipes(filters({ source: 'saved' }))).recipes).toEqual([
      {
        availability: 'unavailable',
        id: RECIPE,
        source: 'community',
        foodId: RECIPE,
        name: 'Tortilla francesa',
      },
    ]);
    await failsWith(w.api().communityRecipe(RECIPE, 'es'), 'not_found');
  });

  it('withdraws at once, refuses an edit that breaks the screening, exports the community (AC3, AC4, AC16)', async () => {
    const w = await publishedWorld();
    const api = w.as(CLIENT);
    await failsWith(
      api.saveRecipe(RECIPE, tortilla({ name: 'Tortilla, llámame al 600123456' })),
      'text_rejected',
    );
    w.as(PRO);
    await w.api().rateRecipe(RECIPE, 4);
    const exported = await w.api().exportData();
    expect(exported.community.ratings).toMatchObject([{ foodId: RECIPE, stars: 4 }]);
    w.as(CLIENT);
    await api.withdrawRecipe(RECIPE);
    await failsWith(api.withdrawRecipe(RECIPE), 'not_found');
    expect((await api.exportData()).community).toMatchObject({
      alias: 'Lucia.Cocina',
      publications: [{ recipeId: RECIPE, status: 'published' }],
    });
    w.as(PRO);
    expect((await w.api().communityRecipes(filters())).recipes).toEqual([]);
  });

  it('rates a dish and shows it on the dish screen with its saves (D8)', async () => {
    const w = await publishedWorld();
    const api = w.as(PRO);
    const dish = mockDishList('es').dishes[0]!;
    expect(await api.rateDish(dish.id, 3)).toEqual({ mean: 3, count: 1, mine: 3 });
    const balanced = dish.variants.find((v) => v.variant === 'balanced') ?? dish.variants[0]!;
    await api.setFavouriteFood(balanced.food.id, true);
    expect(await api.dishWithRating(dish.id, 'es')).toMatchObject({
      dish: { id: dish.id },
      rating: { mean: 3, count: 1, mine: 3 },
      saveCount: 1,
    });
  });
});
