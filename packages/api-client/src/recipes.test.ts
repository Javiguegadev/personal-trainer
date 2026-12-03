import {
  CONSENT_VERSION,
  type CustomFoodUpsertRequest,
  type Food,
  type MealItem,
  type MealItemSaveResponse,
  type Recipe,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { buildRecipe, recipeAsFood } from '@pt/core';
import {
  MutationObserver,
  QueryClient,
  dehydrate,
  hydrate,
  onlineManager,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiClient, isApiError } from './client';
import {
  customFoodsQueryOptions,
  foodKeys,
  foodLogQueryOptions,
  recipeQueryOptions,
  registerCustomFoodMutations,
  registerFoodMutations,
  saveItemVariables,
  type RejectedFoodWrite,
  type SaveMealItemVariables,
  type SaveRecipeVariables,
} from './foods';
import { createMockApiClient } from './mock/backend';
import { MOCK_CATALOG, toMockFood } from './mock/foods';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';

const NOW = new Date('2026-12-03T10:00:00.000Z');
const TODAY = '2026-12-03';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const RECIPE = '73000000-0000-4000-8000-000000000001';
const RECIPE_2 = '73000000-0000-4000-8000-000000000002';
const ONE = '74000000-0000-4000-8000-000000000001';
const WHOLE = '74000000-0000-4000-8000-000000000002';
const YOGURT = '70000000-0000-4000-8000-000000000001';
const ITEM_ID = '50000000-0000-4000-8000-000000000001';
const ING = (n: number) => `75000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

const catalog = (key: string, locale: 'es' | 'en' = 'es') => {
  const food = MOCK_CATALOG.find((f) => f.key === key);
  if (!food) throw new Error(key);
  return toMockFood(food, locale);
};
const MILK = catalog('c-leche-semidesnatada');
const EGG = catalog('d-huevo');

/** 2 eggs and a glass of milk, 2 servings. */
const tortilla = (over: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest => ({
  name: 'Tortilla con leche',
  unit: 'g',
  servings: 2,
  totalQuantity: null,
  ingredients: [
    {
      kind: 'food',
      id: ING(1),
      foodId: EGG.id,
      portion: { kind: 'serving', servingId: EGG.servings[0]!.id, servings: 2 },
    },
    { kind: 'food', id: ING(2), foodId: MILK.id, portion: { kind: 'grams', grams: 100 } },
  ],
  servingIds: { one: ONE, whole: WHOLE },
  locale: 'es',
  ...over,
});

const yogurt: CustomFoodUpsertRequest = {
  name: 'Yogur natural',
  brand: null,
  unit: 'g',
  per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.1, fiberG: null },
  serving: null,
  barcode: null,
  origin: 'manual',
};

/** The recipe the app shows before the API answers, as the recipe screen computes it. */
function preview(request: RecipeUpsertRequest, foods: Food[] = [EGG, MILK]): Recipe {
  const built = buildRecipe(RECIPE, request, new Map(foods.map((f) => [f.id, f])), new Map());
  if (!built.ok) throw new Error(built.error);
  return {
    food: recipeAsFood(RECIPE, request, built.computation, request.locale),
    servings: request.servings,
    totalQuantity: request.totalQuantity,
    ingredients: built.ingredients,
    stale: false,
  };
}

function mockApi(email = 'ana@example.com') {
  const token = mockAccessToken(mockUserFromEmail(email));
  return createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
}

async function setup() {
  const api = mockApi();
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  return { api, ...client(api) };
}

function client(api: ReturnType<typeof createMockApiClient>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerFoodMutations(queryClient, api);
  registerCustomFoodMutations(queryClient, api);
  const observe =
    <V, R>(key: readonly string[]) =>
    (variables: V) =>
      new MutationObserver<R, unknown, V>(queryClient, { mutationKey: key }).mutate(variables);
  return {
    queryClient,
    saveRecipe: observe<SaveRecipeVariables, Recipe>(foodKeys.saveRecipe),
    saveItem: observe<SaveMealItemVariables, MealItemSaveResponse>(foodKeys.saveItem),
    own: (locale: 'es' | 'en' = 'es') =>
      queryClient.getQueryData<Food[]>(foodKeys.customFoods(locale)) ?? [],
    log: () => queryClient.getQueryData<MealItem[]>(foodKeys.log) ?? [],
    load: async () => {
      await queryClient.fetchQuery(customFoodsQueryOptions(api, 'es'));
      await queryClient.fetchQuery(customFoodsQueryOptions(api, 'en'));
      await queryClient.fetchQuery(foodLogQueryOptions(api, TODAY));
    },
  };
}

const firstItem = (food: Food) =>
  saveItemVariables(
    ITEM_ID,
    {
      kind: 'food',
      foodId: food.id,
      portion: { kind: 'serving', servingId: ONE, servings: 1 },
      inputMethod: 'custom',
      localDate: TODAY,
      mealType: 'dinner',
      recordedAt: at(60),
      today: TODAY,
      locale: 'es',
    },
    food,
  );

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const codeOf = (error: unknown) => (isApiError(error) ? error.code : String(error));
const fieldsOf = (error: unknown) => (isApiError(error) ? error.fields : {});

afterEach(() => onlineManager.setOnline(true));

describe('createApiClient: recipes (spec 020)', () => {
  it('reads and saves a recipe on its routes', async () => {
    const recipe = preview(tortilla());
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createApiClient({
      baseUrl: 'https://api.test',
      getAccessToken: async () => 'token',
      fetchImpl: (async (input: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ url: String(input), init });
        return Response.json({ recipe });
      }) as typeof fetch,
    });
    expect(await api.recipe(RECIPE, 'en')).toEqual(recipe);
    expect(await api.saveRecipe(RECIPE, tortilla())).toEqual(recipe);
    expect(calls.map((c) => [c.init.method ?? 'GET', c.url])).toEqual([
      ['GET', `https://api.test/me/recipes/${RECIPE}?locale=en`],
      ['PUT', `https://api.test/me/recipes/${RECIPE}`],
    ]);
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual(tortilla());
  });
});

describe('mock backend: drinks in ml (spec 020 AC1, AC3, AC5)', () => {
  it('serves the catalog drinks in ml with their density and values per 100 ml', () => {
    expect(MILK).toMatchObject({ unit: 'ml', density: 1.03 });
    // 47.7 kcal per 100 g × 1.03.
    expect(MILK.per100g.kcal).toBe(49.13);
    expect(EGG).toMatchObject({ unit: 'g', density: null });
  });

  it('converts grams written in g before the drink moved to ml', async () => {
    const { api } = await setup();
    const { item } = await api.saveMealItem(ITEM_ID, {
      kind: 'food',
      foodId: MILK.id,
      portion: { kind: 'grams', grams: 250, unit: 'g' },
      inputMethod: 'repeat',
      localDate: TODAY,
      mealType: 'breakfast',
      recordedAt: at(10),
      today: TODAY,
      locale: 'es',
    });
    expect(item).toMatchObject({ grams: 243, unit: 'ml' });
  });

  it('refuses servings beyond 2000 ml', async () => {
    const { api } = await setup();
    const water = catalog('e-agua-mineral');
    const bottle = water.servings.find((s) => s.grams === 1500)!;
    const error = await api
      .saveMealItem(ITEM_ID, {
        kind: 'food',
        foodId: water.id,
        portion: { kind: 'serving', servingId: bottle.id, servings: 2 },
        inputMethod: 'search',
        localDate: TODAY,
        mealType: 'lunch',
        recordedAt: at(10),
        today: TODAY,
        locale: 'es',
      })
      .catch((e: unknown) => e);
    expect(fieldsOf(error)).toEqual({ 'portion.servings': 'too_big' });
  });
});

describe('mock backend: recipes (spec 020 AC11–AC19)', () => {
  it('stores a recipe with values from its foods, in both languages', async () => {
    const { api } = await setup();
    const saved = await api.saveRecipe(RECIPE, tortilla());
    expect(saved).toEqual(preview(tortilla()));
    expect(saved.food.servings.map((s) => s.label)).toEqual(['1 ración', 'Receta entera']);
    const inEnglish = await api.recipe(RECIPE, 'en');
    expect(inEnglish.food.servings.map((s) => s.label)).toEqual(['1 serving', 'Whole recipe']);
    expect((await api.customFoods('en')).foods[0]!.servings[0]!.label).toBe('1 serving');
    expect((await api.getFood(RECIPE, 'en')).servings[0]!.label).toBe('1 serving');
  });

  it('applies the rules of the API (AC11, AC14)', async () => {
    const { api } = await setup();
    await api.saveRecipe(RECIPE, tortilla());
    const nested = await api
      .saveRecipe(
        RECIPE_2,
        tortilla({
          servingIds: { one: ING(8), whole: ING(9) },
          ingredients: [
            {
              kind: 'food',
              id: ING(3),
              foodId: RECIPE,
              portion: { kind: 'serving', servingId: ONE, servings: 1 },
            },
          ],
        }),
      )
      .catch((e: unknown) => e);
    expect(codeOf(nested)).toBe('recipe_in_recipe');
    expect(codeOf(await api.saveRecipe(EGG.id, tortilla()).catch((e: unknown) => e))).toBe(
      'not_found',
    );
    expect(codeOf(await api.saveCustomFood(RECIPE, yogurt).catch((e: unknown) => e))).toBe(
      'not_found',
    );
    const concentrated = await api
      .saveRecipe(RECIPE, tortilla({ totalQuantity: 10 }))
      .catch((e: unknown) => e);
    expect(fieldsOf(concentrated)).toEqual({ totalQuantity: 'too_concentrated' });
    expect(codeOf(await api.recipe(RECIPE_2, 'es').catch((e: unknown) => e))).toBe('not_found');
  });

  it('says when an own ingredient changed, and keeps it once deleted (AC16, AC17)', async () => {
    const { api } = await setup();
    await api.saveCustomFood(YOGURT, yogurt);
    const withYogurt = tortilla({
      ingredients: [
        { kind: 'food', id: ING(4), foodId: YOGURT, portion: { kind: 'grams', grams: 125 } },
      ],
    });
    await api.saveRecipe(RECIPE, withYogurt);
    expect((await api.recipe(RECIPE, 'es')).stale).toBe(false);
    await api.saveCustomFood(YOGURT, { ...yogurt, per100g: { ...yogurt.per100g, kcal: 90 } });
    expect((await api.recipe(RECIPE, 'es')).stale).toBe(true);

    await api.deleteCustomFood(YOGURT);
    const kept = await api.recipe(RECIPE, 'es');
    expect(kept).toMatchObject({
      stale: false,
      ingredients: [{ id: ING(4), foodId: null, label: 'Yogur natural' }],
    });
    const again = await api.saveRecipe(
      RECIPE,
      tortilla({ ingredients: [{ kind: 'kept', id: ING(4) }] }),
    );
    expect(again.ingredients[0]).toMatchObject({ foodId: null, nutrients: { kcal: 76.25 } });
  });

  it('is logged, deleted with its ingredients and exported (AC13, AC16, AC19)', async () => {
    const { api } = await setup();
    const saved = await api.saveRecipe(RECIPE, tortilla());
    await api.saveMealItem(ITEM_ID, firstItem(saved.food).request);
    expect((await api.exportData()).recipeIngredients.map((i) => [i.recipeId, i.id])).toEqual([
      [RECIPE, ING(1)],
      [RECIPE, ING(2)],
    ]);
    await api.deleteCustomFood(RECIPE);
    expect((await api.listFoodLog({ from: TODAY, to: TODAY })).items).toMatchObject([
      { id: ITEM_ID, foodId: null, label: 'Tortilla con leche' },
    ]);
    expect((await api.exportData()).recipeIngredients).toEqual([]);
  });
});

describe('recipe mutations (spec 020 AC13, AC18)', () => {
  it('shows a new recipe at once in both languages, and to the recipe screen', async () => {
    const { api, queryClient, saveRecipe, own, load } = await setup();
    await load();
    const pending = saveRecipe({ id: RECIPE, request: tortilla(), preview: preview(tortilla()) });
    await tick();
    expect(own('es').map((f) => [f.id, f.servings[0]!.label])).toEqual([[RECIPE, '1 ración']]);
    expect(own('en').map((f) => [f.id, f.servings[0]!.label])).toEqual([[RECIPE, '1 serving']]);
    expect(queryClient.getQueryData<Food>(foodKeys.food(RECIPE, 'es'))?.origin).toBe('recipe');
    expect(
      queryClient.getQueryData<Recipe>(foodKeys.recipe(RECIPE, 'es'))?.ingredients,
    ).toHaveLength(2);
    await pending;
    expect(await queryClient.fetchQuery(recipeQueryOptions(api, RECIPE, 'es'))).toEqual(
      preview(tortilla()),
    );
  });

  it('sends a recipe made offline before its first item, after a restart', async () => {
    const { api, queryClient, saveRecipe, saveItem, own, log, load } = await setup();
    await load();
    onlineManager.setOnline(false);
    const recipe = preview(tortilla());
    void saveRecipe({ id: RECIPE, request: tortilla(), preview: recipe });
    void saveItem(firstItem(recipe.food));
    await tick();
    expect(own().map((f) => f.id)).toEqual([RECIPE]);
    expect(log()).toMatchObject([{ id: ITEM_ID, foodId: RECIPE, servingLabel: '1 ración' }]);

    const saved = JSON.parse(JSON.stringify(dehydrate(queryClient))) as ReturnType<
      typeof dehydrate
    >;
    const restarted = client(api);
    hydrate(restarted.queryClient, saved);
    onlineManager.setOnline(true);
    await restarted.queryClient.resumePausedMutations();

    expect((await api.customFoods('es')).foods.map((f) => f.id)).toEqual([RECIPE]);
    expect((await api.listFoodLog({ from: TODAY, to: TODAY })).items).toMatchObject([
      { id: ITEM_ID, foodId: RECIPE, label: 'Tortilla con leche', inputMethod: 'custom' },
    ]);
    expect(restarted.queryClient.getQueryData(foodKeys.rejected) ?? null).toBeNull();
  });

  it('undoes a recipe the API rejects and says why', async () => {
    const { queryClient, saveRecipe, own, load } = await setup();
    await load();
    const request = tortilla({ totalQuantity: 10 });
    await saveRecipe({ id: RECIPE, request, preview: preview(request) }).catch(() => null);
    expect(own()).toEqual([]);
    expect(queryClient.getQueryData<RejectedFoodWrite>(foodKeys.rejected)).toMatchObject({
      id: RECIPE,
      code: 'validation_error',
      fields: { totalQuantity: 'too_concentrated' },
    });
    expect(queryClient.getQueryData(foodKeys.recipe(RECIPE, 'es'))).toBeUndefined();
    expect(queryClient.getQueryData(foodKeys.food(RECIPE, 'es'))).toBeUndefined();
  });
});
