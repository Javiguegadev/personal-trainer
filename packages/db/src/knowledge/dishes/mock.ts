import { resolve } from 'node:path';
import { dishVariantName } from './build';
import { dishesDir, type DishFiles } from './load';
import { ingredientKeys } from './values';

/**
 * The dish catalog for the mock backend of `@pt/api-client` (web mock build and E2E, spec 025): the
 * dishes as the CSVs write them and the per-100 values of their ingredients from the snapshot. The mock
 * computes each variant with the same `@pt/core` functions as `import:dishes`. Written by
 * `dishes:snapshot`; a test fails when it is out of date.
 */

export const mockDishesPath = resolve(dishesDir, '../../../../api-client/src/mock/dishes.json');

type Per100 = [kcal: number, proteinG: number, carbsG: number, fatG: number, fiberG: number | null];

/** The shape `@pt/api-client/mock` reads (`mock/dishes.ts` checks it). */
export interface MockDishData {
  foods: {
    key: string;
    nameEs: string;
    nameEn: string;
    unit: 'g' | 'ml';
    density: number | null;
    per100: Per100;
  }[];
  dishes: {
    key: string;
    nameEs: string;
    nameEn: string;
    stepsEs: string[];
    stepsEn: string[];
    mealTypes: string[];
    diets: string[];
    allergens: string[];
    prepMinutes: number;
    pregnancyAvoid: boolean;
    variants: {
      variant: string;
      /** The variant's food name ("Pollo al curry · ligero"). */
      nameEs: string;
      nameEn: string;
      /** `[food key, grams or ml]`, for one serving. */
      ingredients: [string, number][];
    }[];
  }[];
}

/** The mock's data from the committed files (run after the snapshot: every ingredient has values). */
export function mockDishData(files: DishFiles): MockDishData {
  const foods = ingredientKeys(files.parsed.dishes).map((key) => {
    const entry = files.foods.get(key);
    const values = files.values.get(key);
    if (!entry || !values) throw new Error(`mockDishData: ${key} has no entry or no values`);
    return {
      key,
      nameEs: entry.nameEs,
      nameEn: entry.nameEn,
      unit: entry.unit,
      density: entry.density,
      per100: [
        values.kcal,
        values.proteinG,
        values.carbsG,
        values.fatG,
        values.fiberG,
      ] satisfies Per100,
    };
  });
  const dishes = files.parsed.dishes.map((dish) => ({
    key: dish.key,
    nameEs: dish.nameEs,
    nameEn: dish.nameEn,
    stepsEs: dish.stepsEs,
    stepsEn: dish.stepsEn,
    mealTypes: dish.mealTypes,
    diets: dish.diets,
    allergens: [...dish.allergens],
    prepMinutes: dish.prepMinutes,
    pregnancyAvoid: dish.pregnancyAvoid,
    variants: dish.variants.map((v) => ({
      variant: v.variant,
      nameEs: dishVariantName(dish, v.variant, 'es'),
      nameEn: dishVariantName(dish, v.variant, 'en'),
      ingredients: v.ingredients.map((i): [string, number] => [i.foodKey, i.quantity]),
    })),
  }));
  return { foods, dishes };
}

/** One food or dish per line, so a change to the CSVs shows as a readable diff. */
export function formatMockDishData(data: MockDishData): string {
  const lines = (rows: readonly unknown[]) => rows.map((row) => JSON.stringify(row)).join(',\n');
  return `{\n"foods": [\n${lines(data.foods)}\n],\n"dishes": [\n${lines(data.dishes)}\n]\n}\n`;
}
