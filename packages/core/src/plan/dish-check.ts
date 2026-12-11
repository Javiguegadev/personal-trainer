import {
  DISH_VARIANTS,
  MEAL_PLAN_LIMITS,
  type DietOrigin,
  type DishDiet,
  type DishVariant,
  type EuAllergen,
  type Nutrients,
} from '@pt/contracts';
import { euAllergensOf, nameAllergens } from '../food/allergens';

/**
 * The checks of a curated dish (spec 025 AC1), run by the importer's test on the dish CSVs: every
 * ingredient curated, the dish's allergens and diets true to its ingredients, every variant within its
 * intent.
 */

/** A variant's intent (AC1); the professional reviews the numbers. */
export const VARIANT_INTENTS = {
  /** `high_protein`: at least this share of the kcal from protein. */
  highProteinKcalShare: 0.25,
  /** `light`: at most this share of the `balanced` variant's kcal per serving. */
  lightKcalShare: 0.8,
  /** `light`: "same volume", a serving within this share of the `balanced` serving's weight. */
  lightGramsTolerance: 0.1,
  /** `energy`: at least this share of the kcal from carbohydrate. */
  energyCarbsKcalShare: 0.5,
} as const;

const KCAL_PER_G = { protein: 4, carbs: 4 } as const;

export interface DishCheckIngredient {
  /** The food's key in the catalog, to name it in an issue. */
  key: string;
  /** The names the dictionary reads, es and en. */
  names: readonly string[];
  /** True when the food's allergen tags are complete (`foods.allergens_curated`). */
  allergensCurated: boolean;
  /** Allergens and traces as Open Food Facts tags. */
  tags: readonly string[];
  dietOrigin: DietOrigin | null;
}

export interface DishCheckVariant {
  variant: DishVariant;
  /** One serving's values, computed from the ingredients (spec 020). */
  /** One serving's values, computed from the ingredients (spec 020), and its weight. */
  perServing: ServingValues;
  ingredients: readonly DishCheckIngredient[];
}

export type ServingValues = Pick<Nutrients, 'kcal' | 'proteinG' | 'carbsG'> & { grams: number };

export interface DishCheckInput {
  /** The dish's names and steps in es and en: "rebozar en pan rallado" says gluten. */
  names: readonly string[];
  diets: readonly DishDiet[];
  allergens: readonly EuAllergen[];
  variants: readonly DishCheckVariant[];
}

export type DishIssue =
  | { kind: 'no_balanced' }
  | { kind: 'repeated_variant'; variant: DishVariant }
  | { kind: 'too_many_ingredients'; variant: DishVariant }
  | { kind: 'uncurated_ingredient'; food: string }
  | { kind: 'missing_allergen'; allergen: EuAllergen; food: string }
  | { kind: 'diet_mismatch'; expected: DishDiet[] }
  | { kind: 'variant_intent'; variant: DishVariant };

/** The diets ingredients of these origins fit: `vegan` only plant, `vegetarian` no fish or meat… */
export function dietsFor(origins: readonly DietOrigin[]): DishDiet[] {
  const has = (origin: DietOrigin) => origins.includes(origin);
  const diets: DishDiet[] = ['omnivore'];
  if (!has('meat')) diets.push('pescatarian');
  if (!has('meat') && !has('fish')) diets.push('vegetarian');
  if (origins.every((origin) => origin === 'plant')) diets.push('vegan');
  return diets;
}

/** Whether a variant's serving meets its intent against the dish's `balanced` serving (AC1). */
export function meetsIntent(
  variant: DishVariant,
  serving: ServingValues,
  balanced: ServingValues | null,
): boolean {
  if (serving.kcal <= 0) return false;
  switch (variant) {
    case 'balanced':
      return true;
    case 'high_protein':
      return (
        (serving.proteinG * KCAL_PER_G.protein) / serving.kcal >=
        VARIANT_INTENTS.highProteinKcalShare
      );
    case 'light':
      return (
        balanced !== null &&
        serving.kcal <= balanced.kcal * VARIANT_INTENTS.lightKcalShare &&
        Math.abs(serving.grams - balanced.grams) <=
          balanced.grams * VARIANT_INTENTS.lightGramsTolerance
      );
    case 'energy':
      return (
        (serving.carbsG * KCAL_PER_G.carbs) / serving.kcal >= VARIANT_INTENTS.energyCarbsKcalShare
      );
  }
}

/** Everything wrong with a dish (AC1); empty when it can ship. */
export function checkDish(dish: DishCheckInput): DishIssue[] {
  const issues: DishIssue[] = [];
  const balanced = dish.variants.find((v) => v.variant === 'balanced');
  if (!balanced) issues.push({ kind: 'no_balanced' });
  for (const variant of DISH_VARIANTS) {
    if (dish.variants.filter((v) => v.variant === variant).length > 1) {
      issues.push({ kind: 'repeated_variant', variant });
    }
  }

  const origins: DietOrigin[] = [];
  const seen = new Set<string>();
  for (const variant of dish.variants) {
    if (variant.ingredients.length > MEAL_PLAN_LIMITS.dishIngredientsMax) {
      issues.push({ kind: 'too_many_ingredients', variant: variant.variant });
    }
    if (!meetsIntent(variant.variant, variant.perServing, balanced?.perServing ?? null)) {
      issues.push({ kind: 'variant_intent', variant: variant.variant });
    }
    for (const ingredient of variant.ingredients) {
      if (seen.has(ingredient.key)) continue;
      seen.add(ingredient.key);
      if (!ingredient.allergensCurated || ingredient.dietOrigin === null) {
        issues.push({ kind: 'uncurated_ingredient', food: ingredient.key });
        continue;
      }
      origins.push(ingredient.dietOrigin);
      const said = new Set([
        ...euAllergensOf(ingredient.tags),
        ...ingredient.names.flatMap(nameAllergens),
      ]);
      for (const allergen of said) {
        if (!dish.allergens.includes(allergen)) {
          issues.push({ kind: 'missing_allergen', allergen, food: ingredient.key });
        }
      }
    }
  }

  for (const allergen of new Set(dish.names.flatMap(nameAllergens))) {
    if (!dish.allergens.includes(allergen)) {
      issues.push({ kind: 'missing_allergen', allergen, food: 'dish' });
    }
  }

  const expected = dietsFor(origins);
  const same =
    expected.length === dish.diets.length && expected.every((diet) => dish.diets.includes(diet));
  if (!same) issues.push({ kind: 'diet_mismatch', expected });
  return issues;
}
