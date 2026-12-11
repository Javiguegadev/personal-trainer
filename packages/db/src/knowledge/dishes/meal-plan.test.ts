/**
 * The free meal plan of `@pt/core` on the real dish catalog (spec 025 AC6, AC16): ten profiles from
 * 1,500 to 3,500 kcal, every diet, with and without allergies, over a week. It lives here, next to the
 * dish CSVs, because `@pt/core` cannot read files.
 */
import {
  MEAL_PLAN_LIMITS,
  type DietType,
  type Dish,
  type EuAllergen,
  type MacroTotals,
  type MealPlan,
  type MealsPerDay,
  type SafetyFlag,
} from '@pt/contracts';
import { buildMealPlan, type MealPlanInput } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { toDish } from './build';
import { builtDishes } from './load';

const DISHES: Dish[] = builtDishes().map((d) => toDish(d, 'es'));
const byFood = new Map(
  DISHES.flatMap((dish) => dish.variants.map((v) => [v.food.id, { dish, variant: v }] as const)),
);

const MONDAY = '2026-12-14';
const WEEK = Array.from({ length: 7 }, (_, i) => `2026-12-${14 + i}`);

const targets = (proteinG: number, carbsG: number, fatG: number): MacroTotals => ({
  kcal: proteinG * 4 + carbsG * 4 + fatG * 9,
  proteinG,
  carbsG,
  fatG,
});

/** The ingredient with the most protein of the slot's variant, as `@pt/core` reads it. */
function mainProtein(foodId: string): string | null {
  const variant = byFood.get(foodId)?.variant;
  let best: { id: string; protein: number } | null = null;
  for (const i of variant?.ingredients ?? []) {
    if (i.foodId !== null && (!best || i.nutrients.proteinG > best.protein)) {
      best = { id: i.foodId, protein: i.nutrients.proteinG };
    }
  }
  return best?.id ?? null;
}

function expectHardRules(plan: MealPlan, diet: DietType, allergens: readonly EuAllergen[]) {
  for (const slot of plan.days.flatMap((d) => d.slots)) {
    const dish = byFood.get(slot.foodId)?.dish;
    expect(dish, slot.label).toBeDefined();
    if (!dish) continue;
    if (diet !== 'omnivore' && diet !== 'other') expect(dish.diets).toContain(diet);
    for (const tag of allergens) expect(dish.allergens).not.toContain(tag);
  }
}

function expectVariety(plan: MealPlan) {
  const uses = plan.days.flatMap((d) =>
    d.slots.map((s) => ({ key: s.dishId, day: WEEK.indexOf(d.localDate), meal: s.mealType })),
  );
  for (const use of uses) {
    const same = uses.filter((u) => u.key === use.key);
    const repeatable = ['breakfast', 'mid_morning', 'afternoon_snack'].includes(use.meal);
    expect(same.length).toBeLessThanOrEqual(
      repeatable ? MEAL_PLAN_LIMITS.repeatableMaxPerPlan : MEAL_PLAN_LIMITS.dishMaxPerPlan,
    );
    for (const other of same) {
      if (other !== use) expect(Math.abs(use.day - other.day)).toBeGreaterThan(1);
    }
  }
  for (const day of plan.days) {
    const lunch = day.slots.find((s) => s.mealType === 'lunch');
    const dinner = day.slots.find((s) => s.mealType === 'dinner');
    if (lunch && dinner) expect(mainProtein(lunch.foodId)).not.toBe(mainProtein(dinner.foodId));
  }
}

interface Case {
  name: string;
  diet: DietType;
  t: [number, number, number];
  allergies?: string[];
  allergens?: EuAllergen[];
  meals?: MealsPerDay;
  goal?: 'lose' | 'maintain' | 'gain';
  focus?: 'hypertrophy' | 'strength' | 'sport_performance' | 'general_fitness';
  flags?: SafetyFlag[];
  floor: number;
  fatMin: number;
}

const CASES: Case[] = [
  {
    name: 'woman losing, 1,500 kcal',
    diet: 'omnivore',
    t: [110, 150, 50],
    goal: 'lose',
    floor: 1300,
    fatMin: 36,
  },
  {
    name: 'man maintaining, 2,500 kcal',
    diet: 'omnivore',
    t: [140, 300, 80],
    floor: 1700,
    fatMin: 48,
  },
  {
    name: 'man gaining, hypertrophy, 3,500 kcal',
    diet: 'omnivore',
    t: [160, 480, 105],
    goal: 'gain',
    focus: 'hypertrophy',
    floor: 1800,
    fatMin: 48,
  },
  { name: 'vegan woman, 1,900 kcal', diet: 'vegan', t: [85, 250, 62], floor: 1300, fatMin: 36 },
  {
    name: 'vegetarian man losing, 2,100 kcal',
    diet: 'vegetarian',
    t: [130, 225, 70],
    goal: 'lose',
    floor: 1700,
    fatMin: 45,
  },
  {
    name: 'pescatarian, milk allergy, 2,000 kcal',
    diet: 'pescatarian',
    t: [100, 250, 66],
    allergies: ['leche'],
    allergens: ['en:milk'],
    floor: 1400,
    fatMin: 38,
  },
  {
    name: 'coeliac, strength, 2,300 kcal',
    diet: 'omnivore',
    t: [160, 250, 72],
    allergies: ['celiaquía'],
    allergens: ['en:gluten'],
    focus: 'strength',
    floor: 1700,
    fatMin: 48,
  },
  {
    name: 'minor, 2,700 kcal',
    diet: 'omnivore',
    t: [120, 360, 85],
    flags: ['teen_limited'],
    floor: 1600,
    fatMin: 40,
  },
  {
    name: 'vegetarian, egg and nut allergy, 3 meals, 1,800 kcal',
    diet: 'vegetarian',
    t: [100, 210, 60],
    allergies: ['huevo', 'frutos secos'],
    allergens: ['en:eggs', 'en:nuts', 'en:peanuts'],
    goal: 'lose',
    meals: 3,
    floor: 1300,
    fatMin: 36,
  },
  {
    name: 'sport performance, 5 meals, 3,000 kcal',
    diet: 'omnivore',
    t: [150, 420, 80],
    focus: 'sport_performance',
    meals: 5,
    floor: 1800,
    fatMin: 45,
  },
];

describe('buildMealPlan on the dish catalog (spec 025 AC6, AC16)', () => {
  it.each(CASES)('fills a week within tolerance and every hard rule: $name', (c) => {
    const input: MealPlanInput = {
      request: {
        days: WEEK,
        mealsPerDay: c.meals ?? 4,
        maxPrepMinutes: null,
        useOwnRecipes: false,
        seed: 1,
      },
      dishes: DISHES,
      ownRecipes: [],
      targets: targets(...c.t),
      profile: {
        appliedGoal: c.goal ?? 'maintain',
        trainingFocus: c.focus ?? 'general_fitness',
        flags: c.flags ?? [],
        floorKcal: c.floor,
        fatMinG: c.fatMin,
      },
      prefs: { dietType: c.diet, allergies: c.allergies ?? [], dislikes: [], restrictions: [] },
      existing: [],
    };
    const plan = buildMealPlan(input);
    expect(plan.days.map((d) => d.localDate)).toEqual(WEEK);
    for (const day of plan.days) {
      expect({ date: day.localDate, misses: day.misses }).toEqual({
        date: day.localDate,
        misses: [],
      });
      expect(day.totals.kcal).toBeGreaterThanOrEqual(
        Math.floor(Math.max(input.targets.kcal * 0.95, c.floor)),
      );
      expect(day.totals.fatG).toBeGreaterThanOrEqual(c.fatMin);
    }
    expectHardRules(plan, c.diet, c.allergens ?? []);
    expectVariety(plan);
    expect(plan.notes.filter((n) => n.kind === 'no_dish')).toEqual([]);
  });

  it('is the same plan for the same seed', () => {
    const input: MealPlanInput = {
      request: {
        days: [MONDAY],
        mealsPerDay: 4,
        maxPrepMinutes: 30,
        useOwnRecipes: false,
        seed: 7,
      },
      dishes: DISHES,
      ownRecipes: [],
      targets: targets(140, 300, 80),
      profile: {
        appliedGoal: 'maintain',
        trainingFocus: 'general_fitness',
        flags: [],
        floorKcal: 1700,
        fatMinG: 48,
      },
      prefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [] },
      existing: [],
    };
    expect(buildMealPlan(input)).toEqual(buildMealPlan(input));
  });
});
