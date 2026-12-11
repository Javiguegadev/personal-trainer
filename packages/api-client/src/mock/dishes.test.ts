import {
  CONSENT_VERSION,
  DishListResponseSchema,
  MEAL_PLAN_LIMITS,
  type MealPlanRequest,
} from '@pt/contracts';
import {
  acceptMealPlan,
  addDays,
  buildMealPlan,
  mealPlanInputFrom,
  planChangeBatches,
  planMealRequest,
  stampChanges,
} from '@pt/core';
import { describe, expect, it } from 'vitest';
import { isApiError } from '../client';
import { profileInput } from '../test/fixtures';
import { createMockApiClient } from './backend';
import { MOCK_DISH_FOODS, mockDishList } from './dishes';
import { mockAccessToken, mockUserFromEmail } from './identity';

/** The mock's dish catalog (spec 025): the real CSVs, computed with the importer's core functions. */
const NOW = new Date('2026-11-11T10:00:00.000Z');
const TODAY = '2026-11-11';
const user = mockUserFromEmail('ana@example.com');

function client() {
  return createMockApiClient({
    getAccessToken: async () => mockAccessToken(user),
    onUnauthorized: () => undefined,
    now: () => NOW,
  });
}

async function onboarded() {
  const api = client();
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile(profileInput);
  return api;
}

describe('mock dishes (spec 025)', () => {
  it('serve the 60 dishes of the CSVs in each language, as the contract says', () => {
    const es = DishListResponseSchema.parse(mockDishList('es'));
    const en = DishListResponseSchema.parse(mockDishList('en'));
    expect(es.dishes).toHaveLength(60);
    expect(es.version).toBe(en.version);
    expect(es.dishes.map((d) => d.id)).toEqual(en.dishes.map((d) => d.id));
    const curry = (list: typeof es) => list.dishes.find((d) => d.key === 'pollo-curry-arroz');
    expect(curry(es)?.name).toBe('Pollo al curry con arroz basmati');
    expect(curry(en)?.variants[0]?.ingredients[0]?.label).not.toBe(
      curry(es)?.variants[0]?.ingredients[0]?.label,
    );
    // Names of both languages for the allergy and dislike checks (D15).
    expect(curry(es)?.names).toEqual(curry(en)?.names);
  });

  it('compute each variant from its ingredients: one serving, values per 100 g (AC1)', () => {
    for (const dish of mockDishList('es').dishes) {
      expect(dish.variants[0]?.variant).toBe('balanced');
      for (const { food, ingredients } of dish.variants) {
        const serving = food.servings[0];
        expect(food.origin).toBe('dish');
        expect(food.recipe?.ingredients).toBe(ingredients.length);
        const kcal = ingredients.reduce((sum, i) => sum + i.nutrients.kcal, 0);
        expect((food.per100g.kcal * (serving?.grams ?? 0)) / 100).toBeCloseTo(kcal, 0);
      }
    }
  });

  it('list and read dishes behind the consent, 404 for an unknown one (AC3)', async () => {
    const fresh = client();
    const refused = await fresh.listDishes('es').catch((e: unknown) => e);
    expect(isApiError(refused, 'consent_required')).toBe(true);

    const api = await onboarded();
    const { dishes } = await api.listDishes('es');
    const first = dishes[0]!;
    await expect(api.getDish(first.id, 'en')).resolves.toMatchObject({ id: first.id });
    const missing = await api
      .getDish('00000000-0000-4000-b000-0000000fffff', 'es')
      .catch((e: unknown) => e);
    expect(isApiError(missing, 'not_found')).toBe(true);
  });

  it('find the variants in the food search, after a plain food, and read them by id (AC2)', async () => {
    const api = await onboarded();
    const { foods } = await api.searchFoods('pollo al curry', 'es');
    const variants = foods.filter((f) => f.origin === 'dish');
    expect(variants.map((f) => f.name)).toContain(
      'Pollo al curry con arroz basmati · alto en proteína',
    );
    const plain = await api.searchFoods('huevo', 'es');
    expect(plain.foods[0]?.origin).toBe('catalog');
    expect(plain.foods.some((f) => f.origin === 'dish')).toBe(true);
    const variant = variants[0]!;
    await expect(api.getFood(variant.id, 'en')).resolves.toMatchObject({
      id: variant.id,
      origin: 'dish',
    });
  });

  it('log a variant in quarters of a serving (AC2, D1)', async () => {
    const api = await onboarded();
    const [foodId, food] = [...MOCK_DISH_FOODS][0]!;
    const { item } = await api.saveMealItem('50000000-0000-4000-8000-000000000001', {
      kind: 'food',
      foodId,
      portion: { kind: 'serving', servingId: food.es.servings[0]!.id, servings: 1.25 },
      inputMethod: 'search',
      localDate: TODAY,
      mealType: 'lunch',
      recordedAt: NOW.toISOString(),
      today: TODAY,
      locale: 'es',
    });
    expect(item?.servings).toBe(1.25);
    expect(item?.nutrients.kcal).toBeCloseTo(
      (food.es.per100g.kcal * food.es.servings[0]!.grams * 1.25) / 100,
      0,
    );
  });

  it('give a full free plan for the default profile, accepted and undone in the planner (AC5, AC8)', async () => {
    const api = await onboarded();
    const me = await api.me();
    const { dishes } = await api.listDishes('es');
    const request: MealPlanRequest = {
      days: [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(TODAY, n + 5)),
      mealsPerDay: MEAL_PLAN_LIMITS.defaultMealsPerDay,
      maxPrepMinutes: null,
      useOwnRecipes: false,
      seed: 1,
    };
    const start = mealPlanInputFrom(request, {
      today: TODAY,
      profile: me.profile,
      dietaryPrefs: me.dietaryPrefs,
      targets: me.targets,
      weights: [],
      dishes,
      ownRecipes: [],
      logged: [],
      planned: [],
    });
    if (!start.ok) throw new Error(start.reason);
    const plan = buildMealPlan(start.input);
    expect(plan.days).toHaveLength(7);
    expect(plan.days.filter((d) => d.misses.length > 0)).toEqual([]);

    let n = 0;
    const newId = () => `51000000-0000-4000-8000-${(++n).toString().padStart(12, '0')}`;
    const accepted = acceptMealPlan(plan, start.input, newId, NOW.toISOString());
    expect(accepted.skipped).toBe(0);
    for (const batch of planChangeBatches(accepted.changes).mealItems) {
      await api.savePlanMealChanges(planMealRequest(batch, 'es'));
    }
    const range = { from: TODAY, to: addDays(TODAY, 20) };
    expect((await api.getPlan(range)).mealItems).toHaveLength(28);

    const undo = stampChanges(accepted.undo, new Date(NOW.getTime() + 5000).toISOString());
    for (const batch of planChangeBatches(undo).mealItems) {
      await api.savePlanMealChanges(planMealRequest(batch, 'es'));
    }
    expect((await api.getPlan(range)).mealItems).toEqual([]);
  });
});
