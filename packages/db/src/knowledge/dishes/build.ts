import { createHash } from 'node:crypto';
import {
  CATALOG_FOOD_FIELDS,
  RECIPE_SERVING_LABELS,
  type Dish,
  type DishVariant,
  type Food,
  type Locale,
  type Nutrients,
  type RecipeIngredient,
} from '@pt/contracts';
import {
  checkDish,
  checkRecipe,
  ingredientFromFood,
  recipeNutrition,
  type DishIssue,
  type RecipeComputation,
  type RecipeProblem,
} from '@pt/core';
import type { CatalogEntry } from '../catalog/parse';
import type { DishEntry } from './parse';

/**
 * A dish of the CSVs with its values (spec 025 AC1): each variant is a recipe of one serving whose
 * values `@pt/core` computes from the catalog foods (spec 020), checked by `checkDish`.
 */

/** Per 100 of a food's unit, as `foods` stores it. */
export type IngredientValues = Nutrients;

/** The words a variant adds to the dish's name ("Pollo al curry · ligero"); none for `balanced`. */
export const DISH_VARIANT_NAMES: Record<DishVariant, { es: string; en: string }> = {
  balanced: { es: '', en: '' },
  high_protein: { es: 'alto en proteína', en: 'high protein' },
  light: { es: 'ligero', en: 'light' },
  energy: { es: 'energético', en: 'high energy' },
};

/** A dish variant's name in a locale, as its food is named. */
export function dishVariantName(
  dish: Pick<DishEntry, 'nameEs' | 'nameEn'>,
  variant: DishVariant,
  locale: Locale,
): string {
  const name = locale === 'en' ? dish.nameEn : dish.nameEs;
  const suffix = DISH_VARIANT_NAMES[variant][locale];
  return suffix ? `${name} · ${suffix}` : name;
}

/** The key of a variant's food in `foods`. */
export const dishFoodKey = (dishKey: string, variant: DishVariant) => `dish-${dishKey}-${variant}`;

/** A uuid derived from a name: the same name always gives the same id (tests, ingredient foods). */
export function stableUuid(name: string): string {
  const hex = createHash('sha1').update(name).digest('hex');
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A catalog food as `@pt/core` reads it, in Spanish, with a stable id. */
export function catalogFood(entry: CatalogEntry, values: IngredientValues): Food {
  return {
    ...CATALOG_FOOD_FIELDS,
    id: stableUuid(`food:${entry.key}`),
    key: entry.key,
    name: entry.nameEs,
    per100g: values,
    servings: [],
    source: entry.source,
    unit: entry.unit,
    density: entry.density,
    allergens: entry.allergens,
  };
}

export interface BuiltIngredient {
  entry: CatalogEntry;
  /** The snapshot of its portion, labelled in Spanish, with the food's stable id. */
  ingredient: RecipeIngredient;
}

export interface BuiltVariant {
  variant: DishVariant;
  ingredients: BuiltIngredient[];
  computation: RecipeComputation;
}

export type DishBuildIssue =
  | DishIssue
  | { kind: 'unknown_food'; food: string }
  | { kind: 'no_values'; food: string }
  | { kind: 'recipe'; variant: DishVariant; problem: RecipeProblem };

export interface BuiltDish {
  entry: DishEntry;
  variants: BuiltVariant[];
  /** Empty when the dish can ship (AC1). */
  issues: DishBuildIssue[];
}

/**
 * The values and checks of every dish (AC1). `catalog` holds the curated foods by key; `values` their
 * values per 100 of their unit.
 */
export function buildDishes(
  dishes: readonly DishEntry[],
  catalog: ReadonlyMap<string, CatalogEntry>,
  values: ReadonlyMap<string, IngredientValues>,
): BuiltDish[] {
  return dishes.map((entry) => {
    const issues: DishBuildIssue[] = [];
    const variants: BuiltVariant[] = [];
    for (const variant of entry.variants) {
      const ingredients: BuiltIngredient[] = [];
      for (const [i, item] of variant.ingredients.entries()) {
        const food = catalog.get(item.foodKey);
        if (!food) {
          issues.push({ kind: 'unknown_food', food: item.foodKey });
          continue;
        }
        const per100 = values.get(item.foodKey);
        if (!per100) {
          issues.push({ kind: 'no_values', food: item.foodKey });
          continue;
        }
        const ingredient = ingredientFromFood(
          stableUuid(`ingredient:${entry.key}:${variant.variant}:${i}`),
          catalogFood(food, per100),
          { kind: 'grams', grams: item.quantity },
        );
        if (ingredient) ingredients.push({ entry: food, ingredient });
      }
      const computation = recipeNutrition({
        unit: 'g',
        servings: 1,
        totalQuantity: null,
        parts: ingredients.map(({ entry: food, ingredient }) => ({
          quantity: ingredient.quantity,
          unit: ingredient.unit,
          density: food.density,
          nutrients: ingredient.nutrients,
        })),
      });
      for (const problem of checkRecipe(computation).problems) {
        issues.push({ kind: 'recipe', variant: variant.variant, problem });
      }
      variants.push({ variant: variant.variant, ingredients, computation });
    }
    if (!issues.length) {
      issues.push(
        ...checkDish({
          names: [entry.nameEs, entry.nameEn, ...entry.stepsEs, ...entry.stepsEn],
          diets: entry.diets,
          allergens: entry.allergens,
          variants: variants.map((v) => ({
            variant: v.variant,
            perServing: {
              kcal: v.computation.perServing.kcal,
              proteinG: v.computation.perServing.proteinG,
              carbsG: v.computation.perServing.carbsG,
              grams: v.computation.servingQuantity,
            },
            ingredients: v.ingredients.map(({ entry: food }) => ({
              key: food.key,
              names: [food.nameEs, food.nameEn],
              allergensCurated: food.dietOrigin !== null,
              tags: food.allergens,
              dietOrigin: food.dietOrigin,
            })),
          })),
        }),
      );
    }
    return { entry, variants, issues };
  });
}

/**
 * A built dish as the API returns it (contract `Dish`), with stable ids: for the plan tests on the real
 * catalog (AC6). The API reads the same from the database.
 */
export function toDish(built: BuiltDish, locale: Locale): Dish {
  const { entry } = built;
  const names = new Set([entry.nameEs, entry.nameEn]);
  for (const variant of built.variants) {
    for (const { entry: food } of variant.ingredients) {
      names.add(food.nameEs);
      names.add(food.nameEn);
    }
  }
  return {
    id: stableUuid(`dish:${entry.key}`),
    key: entry.key,
    name: locale === 'en' ? entry.nameEn : entry.nameEs,
    names: [...names],
    steps: locale === 'en' ? entry.stepsEn : entry.stepsEs,
    mealTypes: entry.mealTypes,
    diets: entry.diets,
    allergens: entry.allergens,
    prepMinutes: entry.prepMinutes,
    pregnancyAvoid: entry.pregnancyAvoid,
    variants: built.variants.map((v) => {
      const key = dishFoodKey(entry.key, v.variant);
      const food: Food = {
        ...CATALOG_FOOD_FIELDS,
        id: stableUuid(`food:${key}`),
        key,
        name: dishVariantName(entry, v.variant, locale),
        per100g: v.computation.per100,
        servings: [
          {
            id: stableUuid(`serving:${key}`),
            label: RECIPE_SERVING_LABELS.one[locale],
            grams: v.computation.servingQuantity,
          },
        ],
        source: 'pt-dishes',
        origin: 'dish',
        allergens: entry.allergens,
        recipe: { servings: 1, totalQuantity: null, ingredients: v.ingredients.length },
      };
      return {
        variant: v.variant,
        food,
        ingredients: v.ingredients.map(({ entry: catalogEntry, ingredient }) => ({
          ...ingredient,
          label: locale === 'en' ? catalogEntry.nameEn : catalogEntry.nameEs,
        })),
      };
    }),
  };
}
