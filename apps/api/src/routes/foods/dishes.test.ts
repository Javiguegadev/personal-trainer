import {
  ApiErrorSchema,
  CONSENT_VERSION,
  DishListResponseSchema,
  DishResponseSchema,
  FoodSearchResponseSchema,
  MealItemSaveResponseSchema,
  PlanMealChangesResponseSchema,
} from '@pt/contracts';
import { addDays } from '@pt/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DISH,
  FOOD,
  NOW,
  OTHER_USER_ID,
  TODAY,
  catalogFixture,
  createTestApp,
  dishFixture,
  type FakeToolResult,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
  const dishes = dishFixture();
  t.store.catalog = [...catalogFixture(), ...dishes.foods];
  t.store.dishes = dishes.dishes;
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
});

const UNKNOWN = 'd2000000-0000-4000-8000-0000000000ff';
const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const list = async (locale = 'es') => {
  const res = await t.call('GET', `/dishes?locale=${locale}`);
  expect(res.status).toBe(200);
  return DishListResponseSchema.parse(await res.json());
};

describe('GET /dishes (spec 025 AC1, AC5)', () => {
  it('lists every dish with its variants as foods, balanced first, and their ingredients', async () => {
    const { version, dishes } = await list();
    expect(version).toBe('test-1:1-2');
    expect(dishes).toHaveLength(1);
    const [dish] = dishes;
    expect(dish).toMatchObject({
      id: DISH.toast,
      key: 'tostada-huevo',
      name: 'Tostada con huevo',
      steps: ['Tuesta el pan.', 'Cuaja el huevo a la plancha y sírvelo encima.'],
      mealTypes: ['breakfast', 'afternoon_snack'],
      diets: ['omnivore', 'pescatarian', 'vegetarian'],
      allergens: ['en:gluten', 'en:eggs'],
      prepMinutes: 10,
      pregnancyAvoid: false,
    });
    expect(dish?.variants.map((v) => v.variant)).toEqual(['balanced', 'high_protein']);
    const [balanced, protein] = dish?.variants ?? [];
    expect(balanced?.food).toMatchObject({
      id: DISH.toastBalanced,
      name: 'Tostada con huevo',
      origin: 'dish',
      servings: [{ id: DISH.toastBalancedServing, label: '1 ración', grams: 115 }],
      recipe: { servings: 1, totalQuantity: null, ingredients: 2 },
    });
    expect(protein?.food.name).toBe('Tostada con huevo · alto en proteína');
    expect(protein?.ingredients.map((i) => [i.label, i.quantity])).toEqual([
      ['Pan blanco (barra)', 60],
      ['Huevo', 110],
    ]);
  });

  it('gives every name of the dish and its ingredients in es and en, for the name checks (D15)', async () => {
    const [dish] = (await list()).dishes;
    expect(new Set(dish?.names)).toEqual(
      new Set([
        'Tostada con huevo',
        'Egg on toast',
        'Pan blanco (barra)',
        'White bread (baguette)',
        'Huevo',
        'Egg',
      ]),
    );
  });

  it('answers in English with the locale', async () => {
    const [dish] = (await list('en')).dishes;
    expect(dish?.name).toBe('Egg on toast');
    expect(dish?.steps[0]).toBe('Toast the bread.');
    expect(dish?.variants[1]?.food.name).toBe('Egg on toast · high protein');
    expect(dish?.variants[1]?.food.servings[0]?.label).toBe('1 serving');
    expect(dish?.variants[0]?.ingredients.map((i) => i.label)).toEqual([
      'White bread (baguette)',
      'Egg',
    ]);
  });

  it('leaves out a variant whose food the catalog does not have yet, and counts it in the version', async () => {
    t.store.catalog = t.store.catalog.filter((f) => f.id !== DISH.toastProtein);
    const { version, dishes } = await list();
    expect(version).toBe('test-1:1-1');
    expect(dishes[0]?.variants.map((v) => v.variant)).toEqual(['balanced']);
  });

  it('leaves out a dish with no variant in the catalog', async () => {
    t.store.catalog = catalogFixture();
    expect(await list()).toEqual({ version: 'test-1:0-0', dishes: [] });
  });

  it('refuses an unknown locale', async () => {
    expect((await t.call('GET', '/dishes?locale=fr')).status).toBe(400);
  });

  it('needs a session and the current consent', async () => {
    expect((await t.call('GET', '/dishes', undefined, null)).status).toBe(401);
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    const res = await t.call('GET', '/dishes', undefined, other);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });
});

describe('GET /dishes/{id} (AC3)', () => {
  it('returns the dish in the locale', async () => {
    const res = await t.call('GET', `/dishes/${DISH.toast}?locale=en`);
    expect(res.status).toBe(200);
    const { dish } = DishResponseSchema.parse(await res.json());
    expect(dish.name).toBe('Egg on toast');
    expect(dish.variants).toHaveLength(2);
  });

  it('answers 404 for an unknown dish', async () => {
    const res = await t.call('GET', `/dishes/${UNKNOWN}`);
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe('not_found');
  });

  it('answers 404 for a dish with no variant in the catalog', async () => {
    t.store.catalog = catalogFixture();
    expect((await t.call('GET', `/dishes/${DISH.toast}`)).status).toBe(404);
  });

  it('answers 400 for an id that is not a uuid', async () => {
    expect((await t.call('GET', '/dishes/tostada-huevo')).status).toBe(400);
  });

  it('needs a session and the current consent', async () => {
    expect((await t.call('GET', `/dishes/${DISH.toast}`, undefined, null)).status).toBe(401);
    const other = await t.tokens.sign({ sub: OTHER_USER_ID });
    expect((await t.call('GET', `/dishes/${DISH.toast}`, undefined, other)).status).toBe(403);
  });
});

describe('dish variants as foods (AC2)', () => {
  it('appear in the food search with their dish name and variant', async () => {
    const res = await t.call('GET', '/foods/search?q=tostada&locale=es');
    expect(res.status).toBe(200);
    const { foods } = FoodSearchResponseSchema.parse(await res.json());
    expect(foods.map((f) => [f.name, f.origin])).toEqual([
      ['Tostada con huevo', 'dish'],
      ['Tostada con huevo · alto en proteína', 'dish'],
    ]);
  });

  it('rank after a plain food of the same match', async () => {
    const res = await t.call('GET', '/foods/search?q=huevo&locale=es');
    const { foods } = FoodSearchResponseSchema.parse(await res.json());
    expect(foods[0]?.id).toBe(FOOD.egg);
  });

  it('are logged in quarters of a serving with their snapshot (D1)', async () => {
    const res = await t.call('PUT', '/me/food-log/items/50000000-0000-4000-8000-000000000001', {
      kind: 'food',
      foodId: DISH.toastProtein,
      portion: { kind: 'serving', servingId: DISH.toastProteinServing, servings: 1.25 },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'breakfast',
      recordedAt: NOW.toISOString(),
      today: TODAY,
      locale: 'es',
    });
    expect(res.status).toBe(200);
    const { item } = MealItemSaveResponseSchema.parse(await res.json());
    expect(item).toMatchObject({
      foodId: DISH.toastProtein,
      servings: 1.25,
      grams: 212.5,
      label: 'Tostada con huevo · alto en proteína',
    });
    // 60 g of bread (159.6 kcal) and 110 g of egg (154 kcal), times 1.25.
    expect(item?.nutrients.kcal).toBeCloseTo(392, 0);
  });

  it('are planned like any food', async () => {
    const res = await t.call('POST', '/me/plan/meal-items', {
      locale: 'es',
      upserts: [
        {
          kind: 'food',
          id: '13000000-0000-4000-8000-000000000001',
          foodId: DISH.toastBalanced,
          portion: { kind: 'serving', servingId: DISH.toastBalancedServing, servings: 0.75 },
          localDate: addDays(TODAY, 1),
          mealType: 'breakfast',
          recordedAt: NOW.toISOString(),
        },
      ],
      deletes: [],
    });
    expect(res.status).toBe(200);
    const { mealItems } = PlanMealChangesResponseSchema.parse(await res.json());
    expect(mealItems).toMatchObject([
      { foodId: DISH.toastBalanced, servings: 0.75, label: 'Tostada con huevo' },
    ]);
  });

  it('stay out of the AI drafts’ food search (D20)', async () => {
    t.meal.searches = [['tostada', 'pan']];
    t.meal.answer = () => ({ status: 'ok', items: [] });
    const res = await t.call('POST', '/me/food-log/drafts/text', { text: 'una tostada' });
    expect(res.status).toBe(200);
    const parsed = JSON.parse(t.meal.toolResults[0] ?? '') as FakeToolResult;
    const names = parsed.results.flatMap((r) => r.foods.map((f) => f.name));
    expect(names).toEqual(['Pan blanco (barra)']);
  });
});
