import {
  CATALOG_FOOD_FIELDS,
  CUSTOM_FOOD_LIMITS,
  FOOD_LOG_LIMITS,
  RECIPE_LIMITS,
  RECIPE_SERVING_LABELS,
  type Food,
  type Locale,
  type Nutrients,
  type Portion,
  type QuantityUnit,
  type RecipeIngredient,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { parseDecimal } from '../format';
import type { FormErrorCode } from '../profile/form';
import { USER_FOOD_SOURCE } from './custom-food';
import { convertQuantity, dailyTotals, itemNutrition } from './nutrition';
import { portionPreview } from './portion';

const round = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const roundNutrients = (n: Nutrients, decimals: number): Nutrients => ({
  kcal: round(n.kcal, decimals),
  proteinG: round(n.proteinG, decimals),
  carbsG: round(n.carbsG, decimals),
  fatG: round(n.fatG, decimals),
  fiberG: n.fiberG === null ? null : round(n.fiberG, decimals),
});

/** What a recipe needs of one ingredient: its quantity, the density to convert it and its snapshot. */
export interface RecipePart {
  /** In `unit`. */
  quantity: number;
  unit: QuantityUnit;
  /** Of the ingredient's food; null when it has none (1 ml counts as 1 g). */
  density: number | null;
  nutrients: Nutrients;
}

/** The values of a recipe (spec 020 AC10). */
export interface RecipeComputation {
  /** The ingredients' quantities added up in the recipe's unit. */
  ingredientSum: number;
  /** The final weight or volume typed by the user, if any. */
  totalQuantity: number | null;
  /** The whole recipe: the final quantity typed, else the sum. */
  total: number;
  /**
   * The whole recipe's energy and macros. Fiber sums the known values; null when none is known or when
   * ingredients of unknown fiber bring more than a quarter of the carbohydrates.
   */
  totals: Nutrients;
  /** Per 100 g or ml of the recipe, to two decimals: what the recipe stores as a food. */
  per100: Nutrients;
  /** One serving: total ÷ servings, to one decimal. */
  servingQuantity: number;
  /** One serving as the log computes it from `per100` (AC13). */
  perServing: Nutrients;
  /** Share of the ingredients' sum made of oils and other near-pure fats (AC12). */
  oilShare: number;
}

/**
 * The values of a recipe from its ingredients (spec 020 AC10): each ingredient's quantity in the recipe's
 * unit (converted with its food's density), the total (the final quantity typed, else the sum), the
 * values per 100 and one serving.
 */
export function recipeNutrition(input: {
  unit: QuantityUnit;
  servings: number;
  totalQuantity: number | null;
  parts: readonly RecipePart[];
}): RecipeComputation {
  const quantities = input.parts.map((part) =>
    convertQuantity(part.quantity, part.unit, input.unit, part.density),
  );
  const exactSum = quantities.reduce((sum, q) => sum + q, 0);
  const ingredientSum = round(exactSum, 1);
  const total = input.totalQuantity ?? ingredientSum;
  const summed = dailyTotals(input.parts.map((part) => ({ nutrients: part.nutrients })));
  // Fiber summed over the known values only holds when they cover most of the carbohydrates (AC10).
  const unknownFiberCarbs = input.parts
    .filter((part) => part.nutrients.fiberG === null)
    .reduce((sum, part) => sum + part.nutrients.carbsG, 0);
  const fiberKnown =
    summed.carbsG <= 0 || unknownFiberCarbs / summed.carbsG <= RECIPE_LIMITS.fiberUnknownCarbsShare;
  const totals = roundNutrients({ ...summed, fiberG: fiberKnown ? summed.fiberG : null }, 2);
  const oil = input.parts.reduce(
    (sum, part, i) =>
      part.quantity > 0 && (part.nutrients.fatG * 100) / part.quantity >= RECIPE_LIMITS.oilFatPer100
        ? sum + quantities[i]!
        : sum,
    0,
  );
  const per100 =
    total > 0
      ? roundNutrients(
          {
            kcal: (totals.kcal * 100) / total,
            proteinG: (totals.proteinG * 100) / total,
            carbsG: (totals.carbsG * 100) / total,
            fatG: (totals.fatG * 100) / total,
            fiberG: totals.fiberG === null ? null : (totals.fiberG * 100) / total,
          },
          2,
        )
      : { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null };
  const servingQuantity = round(total / input.servings, 1);
  return {
    ingredientSum,
    totalQuantity: input.totalQuantity,
    total,
    totals,
    per100,
    servingQuantity,
    perServing: itemNutrition(per100, servingQuantity),
    oilShare: exactSum > 0 ? oil / exactSum : 0,
  };
}

export type RecipeProblem = 'too_concentrated' | 'serving_too_large' | 'serving_too_small';

/**
 * What blocks saving a recipe (AC11): values per 100 beyond any food's (a final weight typed too low),
 * a serving that cannot be logged at once; and whether the final quantity, far from the ingredients'
 * sum, asks for confirmation (AC12), as do oils above 15 % of the ingredients: users add the whole
 * frying oil, of which a fried food takes up a small part.
 */
export function checkRecipe(c: RecipeComputation): {
  problems: RecipeProblem[];
  confirmTotal: boolean;
  confirmOil: boolean;
} {
  const problems: RecipeProblem[] = [];
  const p = c.per100;
  if (
    p.kcal > CUSTOM_FOOD_LIMITS.kcalMax ||
    Math.max(p.proteinG, p.carbsG, p.fatG) > CUSTOM_FOOD_LIMITS.macroMax ||
    p.proteinG + p.carbsG + p.fatG > CUSTOM_FOOD_LIMITS.macroSumMax
  ) {
    problems.push('too_concentrated');
  }
  if (c.servingQuantity > FOOD_LOG_LIMITS.gramsMax) problems.push('serving_too_large');
  if (c.servingQuantity < FOOD_LOG_LIMITS.gramsMin) problems.push('serving_too_small');
  const ratio = c.ingredientSum > 0 ? c.total / c.ingredientSum : 1;
  const confirmTotal =
    c.totalQuantity !== null &&
    (ratio < RECIPE_LIMITS.totalConfirmBelow || ratio > RECIPE_LIMITS.totalConfirmAbove);
  return { problems, confirmTotal, confirmOil: c.oilShare > RECIPE_LIMITS.oilConfirmShare };
}

/** A serving of a recipe in both languages, as the API stores it. */
export interface RecipeServing {
  id: string;
  labelEs: string;
  labelEn: string;
  grams: number;
}

/**
 * The servings of a recipe (AC13): "1 ración", and "Receta entera" when there is more than one serving
 * and the whole recipe can be logged at once (at most 2000 g or ml).
 */
export function recipeServings(
  c: RecipeComputation,
  servings: number,
  ids: RecipeUpsertRequest['servingIds'],
): RecipeServing[] {
  const list: RecipeServing[] = [
    {
      id: ids.one,
      labelEs: RECIPE_SERVING_LABELS.one.es,
      labelEn: RECIPE_SERVING_LABELS.one.en,
      grams: c.servingQuantity,
    },
  ];
  const whole = round(c.total, 1);
  if (servings > 1 && whole <= FOOD_LOG_LIMITS.gramsMax) {
    list.push({
      id: ids.whole,
      labelEs: RECIPE_SERVING_LABELS.whole.es,
      labelEn: RECIPE_SERVING_LABELS.whole.en,
      grams: whole,
    });
  }
  return list;
}

/** The portion an ingredient was entered with: servings, or its quantity with its unit (AC16). */
export function recipeIngredientPortion(
  ingredient: Pick<RecipeIngredient, 'servingId' | 'servings' | 'quantity' | 'unit'>,
): Portion {
  if (ingredient.servingId !== null && ingredient.servings !== null) {
    return { kind: 'serving', servingId: ingredient.servingId, servings: ingredient.servings };
  }
  return { kind: 'grams', grams: ingredient.quantity, unit: ingredient.unit };
}

/** The snapshot of one ingredient from its food and portion, like a log item's (spec 005 AC9). */
export function ingredientFromFood(
  id: string,
  food: Food,
  portion: Portion,
): RecipeIngredient | null {
  const preview = portionPreview(food, portion);
  if (!preview) return null;
  return {
    id,
    foodId: food.id,
    servingId: portion.kind === 'serving' ? portion.servingId : null,
    servings: preview.servings,
    servingLabel: preview.servingLabel,
    quantity: preview.grams,
    unit: preview.unit,
    label: food.name,
    nutrients: preview.nutrients,
  };
}

export type BuiltRecipe =
  | { ok: true; ingredients: RecipeIngredient[]; computation: RecipeComputation }
  | {
      ok: false;
      error:
        | 'food_not_found'
        | 'serving_not_found'
        | 'portion_too_large'
        | 'recipe_in_recipe'
        | 'kept_not_found';
      /** Position of the ingredient at fault. */
      index: number;
    };

/**
 * The ingredients and values of a recipe write (AC13, AC14, AC16). `foods` holds the foods the user may
 * read, in the request's locale; `stored` the recipe's stored ingredients. A `kept` ingredient whose food
 * is gone keeps its snapshot; one whose food the user can still read is computed again from it, so a
 * client never saves an old snapshot (AC13, AC17). The values are always computed here, never taken
 * from the client. A portion beyond the log limit (2000 g or ml) is refused, as on a log item.
 */
export function buildRecipe(
  recipeId: string,
  request: RecipeUpsertRequest,
  foods: ReadonlyMap<string, Food>,
  stored: ReadonlyMap<string, RecipeIngredient>,
): BuiltRecipe {
  const ingredients: RecipeIngredient[] = [];
  const densities: (number | null)[] = [];
  for (const [index, input] of request.ingredients.entries()) {
    if (input.kind === 'kept') {
      const kept = stored.get(input.id);
      if (!kept) return { ok: false, error: 'kept_not_found', index };
      const food = kept.foodId ? foods.get(kept.foodId) : undefined;
      if (!food) {
        ingredients.push(kept);
        densities.push(null);
        continue;
      }
      // Its serving may be gone: the quantity, in the unit it was entered in, stays.
      const again =
        ingredientFromFood(kept.id, food, recipeIngredientPortion(kept)) ??
        ingredientFromFood(kept.id, food, { kind: 'grams', grams: kept.quantity, unit: kept.unit });
      if (!again) return { ok: false, error: 'serving_not_found', index };
      if (again.quantity > FOOD_LOG_LIMITS.gramsMax) {
        return { ok: false, error: 'portion_too_large', index };
      }
      ingredients.push(again);
      densities.push(food.density);
      continue;
    }
    const food = foods.get(input.foodId);
    if (!food) return { ok: false, error: 'food_not_found', index };
    // A dish variant is a catalog recipe (spec 025 D24): no recipe nests another.
    if (food.origin === 'recipe' || food.origin === 'dish' || food.id === recipeId) {
      return { ok: false, error: 'recipe_in_recipe', index };
    }
    const ingredient = ingredientFromFood(input.id, food, input.portion);
    if (!ingredient) return { ok: false, error: 'serving_not_found', index };
    if (ingredient.quantity > FOOD_LOG_LIMITS.gramsMax) {
      return { ok: false, error: 'portion_too_large', index };
    }
    ingredients.push(ingredient);
    densities.push(food.density);
  }
  const computation = recipeNutrition({
    unit: request.unit,
    servings: request.servings,
    totalQuantity: request.totalQuantity,
    parts: ingredients.map((ingredient, i) => ({
      quantity: ingredient.quantity,
      unit: ingredient.unit,
      density: densities[i] ?? null,
      nutrients: ingredient.nutrients,
    })),
  });
  return { ok: true, ingredients, computation };
}

/**
 * An ingredient on the recipe screen (AC9, AC16): a food the user picked with its portion, or one as
 * the recipe stored it (its food may be gone, or not on the device yet).
 */
export type RecipeDraftIngredient =
  | { kind: 'food'; id: string; food: Food; portion: Portion }
  | { kind: 'stored'; id: string; stored: RecipeIngredient };

/** The ingredients of the request: a stored one is sent as `kept` and the API computes it again. */
export function recipeDraftInputs(
  draft: readonly RecipeDraftIngredient[],
): RecipeUpsertRequest['ingredients'] {
  return draft.map((ingredient) =>
    ingredient.kind === 'food'
      ? {
          kind: 'food',
          id: ingredient.id,
          foodId: ingredient.food.id,
          portion: ingredient.portion,
        }
      : { kind: 'kept', id: ingredient.id },
  );
}

/**
 * The preview of the recipe screen (AC10, AC17, AC18), computed as the API will compute the save:
 * `foods` are the foods of the stored ingredients the device holds (the cache works offline); a stored
 * ingredient whose food is not there counts with its snapshot.
 */
export function recipeFromDraft(
  recipeId: string,
  request: RecipeUpsertRequest,
  draft: readonly RecipeDraftIngredient[],
  foods: ReadonlyMap<string, Food>,
): BuiltRecipe {
  const known = new Map(foods);
  const stored = new Map<string, RecipeIngredient>();
  for (const ingredient of draft) {
    if (ingredient.kind === 'food') known.set(ingredient.food.id, ingredient.food);
    else stored.set(ingredient.id, ingredient.stored);
  }
  return buildRecipe(recipeId, request, known, stored);
}

/** A recipe as the app and the API return it: one of the user's own foods (AC13, AC18). */
export function recipeAsFood(
  id: string,
  request: Pick<
    RecipeUpsertRequest,
    'name' | 'unit' | 'servings' | 'totalQuantity' | 'servingIds' | 'ingredients'
  >,
  computation: RecipeComputation,
  locale: Locale,
): Food {
  return {
    ...CATALOG_FOOD_FIELDS,
    id,
    key: `user-${id}`,
    name: request.name,
    per100g: computation.per100,
    servings: recipeServings(computation, request.servings, request.servingIds).map((s) => ({
      id: s.id,
      label: locale === 'en' ? s.labelEn : s.labelEs,
      grams: s.grams,
    })),
    source: USER_FOOD_SOURCE,
    origin: 'recipe',
    unit: request.unit,
    recipe: {
      servings: request.servings,
      totalQuantity: request.totalQuantity,
      ingredients: request.ingredients.length,
    },
  };
}

/**
 * A recipe's servings named in a locale (AC13): the first is "1 ración", the second the whole recipe.
 * Other foods are returned as they are. For a recipe kept in one language (the app's cache, the mock).
 */
export function recipeInLocale(food: Food, locale: Locale): Food {
  if (food.origin !== 'recipe') return food;
  const labels = [RECIPE_SERVING_LABELS.one, RECIPE_SERVING_LABELS.whole];
  return {
    ...food,
    servings: food.servings.map((s, i) => ({ ...s, label: labels[i]?.[locale] ?? s.label })),
  };
}

/**
 * An ingredient's food changed since the recipe was saved (AC17): its portion, computed again from the
 * food, differs by 0.5 kcal or more, or by 0.5 g or more of protein, carbohydrates or fat (a correction
 * between macros may keep the energy), or its serving is gone. Ingredients whose food is gone or unknown
 * do not count.
 */
export function recipeIsStale(
  ingredients: readonly RecipeIngredient[],
  foods: ReadonlyMap<string, Food>,
): boolean {
  return ingredients.some((ingredient) => {
    const food = ingredient.foodId ? foods.get(ingredient.foodId) : undefined;
    if (!food) return false;
    const preview = portionPreview(food, recipeIngredientPortion(ingredient));
    if (!preview) return true;
    const now = preview.nutrients;
    const then = ingredient.nutrients;
    return (
      Math.abs(now.kcal - then.kcal) >= RECIPE_LIMITS.staleKcal ||
      Math.abs(now.proteinG - then.proteinG) >= RECIPE_LIMITS.staleMacroG ||
      Math.abs(now.carbsG - then.carbsG) >= RECIPE_LIMITS.staleMacroG ||
      Math.abs(now.fatG - then.fatG) >= RECIPE_LIMITS.staleMacroG
    );
  });
}

export type ParsedRecipeTotal =
  { ok: true; total: number | null } | { ok: false; error: FormErrorCode };

/** The optional final weight or volume of the recipe form (AC8): empty, or 1–20000 to one decimal. */
export function parseRecipeTotalField(text: string): ParsedRecipeTotal {
  if (text.trim() === '') return { ok: true, total: null };
  const parsed = parseDecimal(text);
  if (parsed === null) return { ok: false, error: 'invalid_number' };
  const total = round(parsed, 1);
  if (total < RECIPE_LIMITS.totalMin) return { ok: false, error: 'too_small' };
  if (total > RECIPE_LIMITS.totalMax) return { ok: false, error: 'too_big' };
  return { ok: true, total };
}
