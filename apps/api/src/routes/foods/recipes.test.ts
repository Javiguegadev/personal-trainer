import {
  ApiErrorSchema,
  CONSENT_VERSION,
  CustomFoodsResponseSchema,
  ExportResponseSchema,
  FoodSchema,
  FoodSearchResponseSchema,
  MealItemSaveResponseSchema,
  RecipeResponseSchema,
  type CustomFoodUpsertRequest,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FOOD,
  NOW,
  OTHER_USER_ID,
  TODAY,
  USER_ID,
  catalogFixture,
  createTestApp,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
  t.store.catalog = catalogFixture();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
});

const RECIPE = '73000000-0000-4000-8000-000000000001';
const RECIPE_2 = '73000000-0000-4000-8000-000000000002';
const ONE = '74000000-0000-4000-8000-000000000001';
const WHOLE = '74000000-0000-4000-8000-000000000002';
const ONE_2 = '74000000-0000-4000-8000-000000000003';
const WHOLE_2 = '74000000-0000-4000-8000-000000000004';
const ING = (n: number) => `75000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const YOGURT = '70000000-0000-4000-8000-000000000001';
const UNKNOWN = '70000000-0000-4000-8000-0000000000ff';
const ITEM = '50000000-0000-4000-8000-000000000001';

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const recipeOf = async (res: Response) => RecipeResponseSchema.parse(await res.json()).recipe;
const putRecipe = (id: string, body: unknown, bearer?: string | null) =>
  t.call('PUT', `/me/recipes/${id}`, body, bearer);
const getRecipe = (id: string, bearer?: string | null, locale = 'es') =>
  t.call('GET', `/me/recipes/${id}?locale=${locale}`, undefined, bearer);
const otherToken = () => t.tokens.sign({ sub: OTHER_USER_ID });
async function asOther() {
  const token = await otherToken();
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
  return token;
}

/** 2 medium eggs (110 g, 154 kcal) and 50 g of milk (23 kcal): 160 g, 177 kcal, 2 servings. */
const tortilla = (over: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest => ({
  name: 'Tortilla francesa',
  unit: 'g',
  servings: 2,
  totalQuantity: null,
  ingredients: [
    {
      kind: 'food',
      id: ING(1),
      foodId: FOOD.egg,
      portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 2 },
    },
    { kind: 'food', id: ING(2), foodId: FOOD.milk, portion: { kind: 'grams', grams: 50 } },
  ],
  servingIds: { one: ONE, whole: WHOLE },
  locale: 'es',
  ...over,
});

const yogurt = (over: Partial<CustomFoodUpsertRequest> = {}): CustomFoodUpsertRequest => ({
  name: 'Yogur natural',
  brand: null,
  unit: 'g',
  per100g: { kcal: 61, proteinG: 3.5, carbsG: 4.7, fatG: 3.1, fiberG: null },
  serving: null,
  barcode: null,
  origin: 'manual',
  ...over,
});
const putFood = (id: string, body: unknown, bearer?: string | null) =>
  t.call('PUT', `/me/foods/${id}`, body, bearer);

const withYogurt = (over: Partial<RecipeUpsertRequest> = {}) =>
  tortilla({
    name: 'Yogur con huevo',
    servings: 1,
    ingredients: [
      { kind: 'food', id: ING(3), foodId: YOGURT, portion: { kind: 'grams', grams: 100 } },
      {
        kind: 'food',
        id: ING(1),
        foodId: FOOD.egg,
        portion: { kind: 'serving', servingId: FOOD.eggMedium, servings: 1 },
      },
    ],
    ...over,
  });

const itemOf = (foodId: string, over: Record<string, unknown> = {}) => ({
  kind: 'food',
  foodId,
  portion: { kind: 'serving', servingId: ONE, servings: 1 },
  inputMethod: 'custom',
  localDate: TODAY,
  mealType: 'dinner',
  recordedAt: new Date(NOW.getTime() + 60_000).toISOString(),
  today: TODAY,
  locale: 'es',
  ...over,
});

describe('PUT /me/recipes/:id (spec 020 AC11–AC14)', () => {
  it('computes the snapshots and the values from the foods, with two servings (AC13)', async () => {
    const res = await putRecipe(RECIPE, tortilla());
    expect(res.status).toBe(200);
    const recipe = await recipeOf(res);
    expect(recipe).toMatchObject({
      servings: 2,
      totalQuantity: null,
      stale: false,
      food: {
        id: RECIPE,
        name: 'Tortilla francesa',
        origin: 'recipe',
        unit: 'g',
        brand: null,
        recipe: { servings: 2, ingredients: 2 },
        servings: [
          { id: ONE, label: '1 ración', grams: 80 },
          { id: WHOLE, label: 'Receta entera', grams: 160 },
        ],
      },
      ingredients: [
        {
          id: ING(1),
          foodId: FOOD.egg,
          servingId: FOOD.eggMedium,
          servings: 2,
          servingLabel: '1 huevo mediano',
          quantity: 110,
          unit: 'g',
          label: 'Huevo',
          nutrients: { kcal: 154 },
        },
        {
          id: ING(2),
          foodId: FOOD.milk,
          servingId: null,
          quantity: 50,
          label: 'Leche semidesnatada',
          nutrients: { kcal: 23 },
        },
      ],
    });
    expect(recipe.food.per100g.kcal).toBeCloseTo(110.63, 1);
  });

  it('is idempotent, replaces the ingredients and ignores values sent by the client', async () => {
    await putRecipe(RECIPE, tortilla());
    const again = await putRecipe(RECIPE, {
      ...tortilla({ servings: 1, ingredients: tortilla().ingredients.slice(0, 1) }),
      per100g: { kcal: 1, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
    });
    expect(again.status).toBe(200);
    const recipe = await recipeOf(again);
    expect(recipe.ingredients.map((i) => i.id)).toEqual([ING(1)]);
    expect(recipe.food.per100g.kcal).toBe(140);
    // One serving: no "Receta entera".
    expect(recipe.food.servings).toEqual([{ id: ONE, label: '1 ración', grams: 110 }]);
    expect((await recipeOf(await getRecipe(RECIPE))).ingredients).toHaveLength(1);
    const own = CustomFoodsResponseSchema.parse(await (await t.call('GET', '/me/foods')).json());
    expect(own.foods.map((f) => f.id)).toEqual([RECIPE]);
  });

  it('names the servings in the request locale', async () => {
    const recipe = await recipeOf(await putRecipe(RECIPE, tortilla({ locale: 'en' })));
    expect(recipe.food.servings.map((s) => s.label)).toEqual(['1 serving', 'Whole recipe']);
    expect(recipe.ingredients[0]).toMatchObject({ label: 'Egg', servingLabel: '1 medium egg' });
  });

  it('makes a drink in ml, counting 1 g as 1 ml (AC8, AC10)', async () => {
    const res = await putRecipe(
      RECIPE,
      tortilla({
        name: 'Calimocho',
        unit: 'ml',
        servings: 1,
        ingredients: [
          {
            kind: 'food',
            id: ING(1),
            foodId: FOOD.cola,
            portion: { kind: 'serving', servingId: FOOD.colaCan, servings: 1 },
          },
          { kind: 'food', id: ING(2), foodId: FOOD.milk, portion: { kind: 'grams', grams: 100 } },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const recipe = await recipeOf(res);
    expect(recipe.food).toMatchObject({
      unit: 'ml',
      servings: [{ label: '1 ración', grams: 430 }],
    });
    expect(recipe.ingredients.map((i) => [i.quantity, i.unit])).toEqual([
      [330, 'ml'],
      [100, 'g'],
    ]);
  });

  it('blocks values out of range (AC11)', async () => {
    const concentrated = await putRecipe(RECIPE, tortilla({ totalQuantity: 10 }));
    expect(concentrated.status).toBe(400);
    expect(await errorOf(concentrated)).toMatchObject({
      code: 'validation_error',
      fields: { totalQuantity: 'too_concentrated' },
    });
    const large = await putRecipe(RECIPE, tortilla({ servings: 1, totalQuantity: 2500 }));
    expect(large.status).toBe(400);
    expect((await errorOf(large)).fields).toEqual({ servings: 'serving_too_large' });
    const badServing = await putRecipe(
      RECIPE,
      tortilla({
        ingredients: [
          {
            kind: 'food',
            id: ING(1),
            foodId: FOOD.egg,
            portion: { kind: 'serving', servingId: FOOD.milkGlass, servings: 1 },
          },
        ],
      }),
    );
    expect(badServing.status).toBe(400);
    expect((await errorOf(badServing)).fields).toEqual({
      'ingredients.0.portion': 'serving_not_found',
    });
    // 10.5 glasses of 200 g: beyond the 2000 g of one portion.
    const glasses = await putRecipe(
      RECIPE,
      tortilla({
        ingredients: [
          {
            kind: 'food',
            id: ING(1),
            foodId: FOOD.milk,
            portion: { kind: 'serving', servingId: FOOD.milkGlass, servings: 10.5 },
          },
        ],
      }),
    );
    expect(glasses.status).toBe(400);
    expect((await errorOf(glasses)).fields).toEqual({ 'ingredients.0.portion': 'too_big' });
    const noIngredients = await putRecipe(RECIPE, tortilla({ ingredients: [] }));
    expect(noIngredients.status).toBe(400);
    expect((await getRecipe(RECIPE)).status).toBe(404);
  });

  it('refuses another user’s food, an unknown food and a recipe as ingredients (AC14)', async () => {
    const other = await asOther();
    expect((await putFood(YOGURT, yogurt(), other)).status).toBe(200);
    const theirs = await putRecipe(RECIPE, withYogurt());
    expect(theirs.status).toBe(404);
    expect((await errorOf(theirs)).fields).toEqual({ 'ingredients.0.foodId': 'not_found' });
    const unknown = await putRecipe(
      RECIPE,
      tortilla({
        ingredients: [
          { kind: 'food', id: ING(1), foodId: UNKNOWN, portion: { kind: 'grams', grams: 50 } },
        ],
      }),
    );
    expect(unknown.status).toBe(404);

    expect((await putRecipe(RECIPE, tortilla())).status).toBe(200);
    const nested = await putRecipe(
      RECIPE_2,
      tortilla({
        name: 'Doble',
        servingIds: { one: ONE_2, whole: WHOLE_2 },
        ingredients: [
          {
            kind: 'food',
            id: ING(9),
            foodId: RECIPE,
            portion: { kind: 'serving', servingId: ONE, servings: 1 },
          },
        ],
      }),
    );
    expect(nested.status).toBe(400);
    expect((await errorOf(nested)).code).toBe('recipe_in_recipe');
  });

  it('answers 404 for an id that is not one of the user’s recipes (AC14)', async () => {
    expect((await putRecipe(FOOD.egg, tortilla())).status).toBe(404);
    await putFood(YOGURT, yogurt());
    expect((await putRecipe(YOGURT, tortilla())).status).toBe(404);
    // A recipe is not edited as a plain own food.
    await putRecipe(RECIPE, tortilla());
    expect((await putFood(RECIPE, yogurt())).status).toBe(404);
    // Another user cannot read, overwrite or delete it.
    const other = await asOther();
    expect((await getRecipe(RECIPE, other)).status).toBe(404);
    expect((await putRecipe(RECIPE, tortilla({ name: 'Mía' }), other)).status).toBe(404);
    expect((await t.call('DELETE', `/me/foods/${RECIPE}`, undefined, other)).status).toBe(204);
    expect((await recipeOf(await getRecipe(RECIPE))).food.name).toBe('Tortilla francesa');
  });

  it('counts towards the 200 own foods, and still lets the user edit it (AC7)', async () => {
    await putRecipe(RECIPE, tortilla());
    const id = (n: number) => `72000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
    for (let n = 0; n < 199; n++) {
      await t.store.upsertCustomFood(USER_ID, id(n), yogurt({ name: `Alimento ${n}` }), NOW);
    }
    const res = await putRecipe(RECIPE_2, tortilla({ servingIds: { one: ONE_2, whole: WHOLE_2 } }));
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('food_limit_reached');
    expect((await putRecipe(RECIPE, tortilla({ name: 'Editada' }))).status).toBe(200);
    expect((await putFood(YOGURT, yogurt())).status).toBe(400);
  });

  it('needs a token (401) and the current consent (403)', async () => {
    expect((await putRecipe(RECIPE, tortilla(), null)).status).toBe(401);
    expect((await getRecipe(RECIPE, null)).status).toBe(401);
    const noConsent = await otherToken();
    expect((await putRecipe(RECIPE, tortilla(), noConsent)).status).toBe(403);
    expect((await getRecipe(RECIPE, noConsent)).status).toBe(403);
  });
});

describe('GET /me/recipes/:id (spec 020 AC16, AC17)', () => {
  it('answers 404 for an unknown recipe and 400 for a bad id', async () => {
    expect((await getRecipe(RECIPE)).status).toBe(404);
    expect((await getRecipe('not-a-uuid')).status).toBe(400);
  });

  it('says when an ingredient changed, and saving again updates it (AC17)', async () => {
    await putFood(YOGURT, yogurt());
    await putRecipe(RECIPE, withYogurt());
    expect((await recipeOf(await getRecipe(RECIPE))).stale).toBe(false);

    // Under 0.5 kcal per ingredient does not count.
    await putFood(YOGURT, yogurt({ per100g: { ...yogurt().per100g, kcal: 61.4 } }));
    expect((await recipeOf(await getRecipe(RECIPE))).stale).toBe(false);

    await putFood(YOGURT, yogurt({ per100g: { ...yogurt().per100g, kcal: 80 } }));
    const stale = await recipeOf(await getRecipe(RECIPE));
    expect(stale.stale).toBe(true);
    // The stored snapshot stays until the recipe is saved again.
    expect(stale.ingredients[0]!.nutrients.kcal).toBe(61);

    const saved = await recipeOf(await putRecipe(RECIPE, withYogurt()));
    expect(saved.stale).toBe(false);
    expect(saved.ingredients[0]!.nutrients.kcal).toBe(80);
  });

  it('keeps an ingredient whose food was deleted, which can stay or go (AC16)', async () => {
    await putFood(YOGURT, yogurt());
    await putRecipe(RECIPE, withYogurt());
    expect((await t.call('DELETE', `/me/foods/${YOGURT}`)).status).toBe(204);
    const recipe = await recipeOf(await getRecipe(RECIPE));
    expect(recipe.stale).toBe(false);
    expect(recipe.ingredients[0]).toMatchObject({
      id: ING(3),
      foodId: null,
      label: 'Yogur natural',
      nutrients: { kcal: 61 },
    });

    const kept = await putRecipe(
      RECIPE,
      withYogurt({
        ingredients: [{ kind: 'kept', id: ING(3) }, withYogurt().ingredients[1]!],
      }),
    );
    expect(kept.status).toBe(200);
    expect((await recipeOf(kept)).ingredients[0]).toMatchObject({ id: ING(3), foodId: null });

    // A kept ingredient must be one of this recipe's.
    const unknown = await putRecipe(
      RECIPE,
      withYogurt({ ingredients: [{ kind: 'kept', id: ING(8) }] }),
    );
    expect(unknown.status).toBe(400);
    expect((await errorOf(unknown)).fields).toEqual({ 'ingredients.0.id': 'not_found' });

    const removed = await putRecipe(
      RECIPE,
      withYogurt({ ingredients: [withYogurt().ingredients[1]!] }),
    );
    expect((await recipeOf(removed)).ingredients.map((i) => i.id)).toEqual([ING(1)]);
  });
});

describe('a recipe as a food (spec 020 AC13, AC15, AC16, AC19)', () => {
  it('is logged by its serving and found by its name', async () => {
    await putRecipe(RECIPE, tortilla());
    const res = await t.call('PUT', `/me/food-log/items/${ITEM}`, itemOf(RECIPE));
    expect(res.status).toBe(200);
    expect(MealItemSaveResponseSchema.parse(await res.json()).item).toMatchObject({
      foodId: RECIPE,
      servingId: ONE,
      servingLabel: '1 ración',
      label: 'Tortilla francesa',
      grams: 80,
      unit: 'g',
      inputMethod: 'custom',
    });

    const search = FoodSearchResponseSchema.parse(
      await (await t.call('GET', '/foods/search?q=tortilla')).json(),
    );
    expect(search.foods).toMatchObject([
      { id: RECIPE, origin: 'recipe', recipe: { servings: 2, ingredients: 2 } },
    ]);
    const food = FoodSchema.parse(await (await t.call('GET', `/foods/${RECIPE}`)).json());
    expect(food.recipe).toEqual({ servings: 2, totalQuantity: null, ingredients: 2 });
  });

  it('is deleted with its ingredients, and the logged item keeps its snapshot (AC16)', async () => {
    await putRecipe(RECIPE, tortilla());
    await t.call('PUT', `/me/food-log/items/${ITEM}`, itemOf(RECIPE));
    expect((await t.call('DELETE', `/me/foods/${RECIPE}`)).status).toBe(204);
    expect((await getRecipe(RECIPE)).status).toBe(404);
    const log = (await (await t.call('GET', `/me/food-log?from=${TODAY}&to=${TODAY}`)).json()) as {
      items: unknown[];
    };
    expect(log.items).toMatchObject([
      { id: ITEM, foodId: null, label: 'Tortilla francesa', grams: 80 },
    ]);
    const exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.recipeIngredients).toEqual([]);
  });

  it('is in the export with its ingredients (AC19)', async () => {
    await putRecipe(RECIPE, tortilla());
    const exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.customFoods).toMatchObject([{ id: RECIPE, origin: 'recipe' }]);
    expect(exported.recipeIngredients).toMatchObject([
      { recipeId: RECIPE, id: ING(1), label: 'Huevo', quantity: 110 },
      { recipeId: RECIPE, id: ING(2), label: 'Leche semidesnatada', quantity: 50 },
    ]);
  });
});
