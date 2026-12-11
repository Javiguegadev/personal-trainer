import { describe, expect, it } from 'vitest';
import { PortionSchema } from './food';
import {
  MEAL_PLAN_LIMITS,
  MEAL_PLAN_MEALS,
  MEALS_PER_DAY,
  MealPlanRequestSchema,
  MealPlanSlotSchema,
} from './meal-plan';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('the meal structure (spec 025 Assumptions)', () => {
  it.each(MEALS_PER_DAY)('splits the kcal of %i meals over those meals, 100 %% in all', (count) => {
    const split = MEAL_PLAN_LIMITS.kcalSplit[count];
    expect(Object.keys(split)).toEqual([...MEAL_PLAN_MEALS[count]]);
    const total = Object.values(split).reduce((sum, share) => sum + share, 0);
    expect(total).toBeCloseTo(1, 10);
  });
});

describe('MealPlanRequestSchema (AC4)', () => {
  const request = {
    days: ['2026-12-14', '2026-12-15'],
    mealsPerDay: 4,
    maxPrepMinutes: 30,
    useOwnRecipes: false,
    seed: 7,
  };

  it('takes the form', () => {
    expect(MealPlanRequestSchema.parse(request)).toEqual(request);
    expect(MealPlanRequestSchema.safeParse({ ...request, maxPrepMinutes: null }).success).toBe(
      true,
    );
  });

  it('refuses a repeated day, more than 7 days, other meal counts and other times', () => {
    const bad = [
      { days: ['2026-12-14', '2026-12-14'] },
      { days: Array.from({ length: 8 }, (_, i) => `2026-12-${String(10 + i)}`) },
      { days: [] },
      { mealsPerDay: 6 },
      { maxPrepMinutes: 20 },
      { seed: -1 },
    ];
    for (const change of bad) {
      expect(MealPlanRequestSchema.safeParse({ ...request, ...change }).success).toBe(false);
    }
  });
});

describe('servings in quarters (D1)', () => {
  const serving = (servings: number) => ({ kind: 'serving', servingId: id(1), servings });

  it('lets the food log hold the portions a plan scales', () => {
    expect(PortionSchema.safeParse(serving(1.25)).success).toBe(true);
    expect(PortionSchema.safeParse(serving(0.75)).success).toBe(true);
    expect(PortionSchema.safeParse(serving(0.3)).success).toBe(false);
  });

  it('keeps a slot between 0.5 and 2 servings', () => {
    const slot = (servings: number) => ({
      mealType: 'lunch',
      foodId: id(2),
      dishId: id(3),
      variant: 'balanced',
      label: 'Pollo al curry',
      servings,
      portion: serving(servings),
      nutrients: { kcal: 500, proteinG: 30, carbsG: 50, fatG: 15, fiberG: null },
    });
    expect(MealPlanSlotSchema.safeParse(slot(1.75)).success).toBe(true);
    expect(MealPlanSlotSchema.safeParse(slot(0.25)).success).toBe(false);
    expect(MealPlanSlotSchema.safeParse(slot(2.25)).success).toBe(false);
  });
});
