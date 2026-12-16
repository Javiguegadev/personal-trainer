import {
  CUSTOM_FOOD_LIMITS,
  type Food,
  type Locale,
  type Recipe,
  type RecipeIngredient,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { buildRecipe, checkRecipe, recipeIsStale, recipeServings } from '@pt/core';
import type { CatalogFood, Deps, StoredRecipe } from '../deps';
import { resolveFoods, toFood, type Catalog } from './foods';

export type RecipeSaveResult =
  | { status: 'saved'; recipe: Recipe }
  | { status: 'invalid'; fields: Record<string, string> }
  | { status: 'not_found'; fields: Record<string, string> }
  | { status: 'recipe_in_recipe' }
  | { status: 'food_limit_reached' }
  | { status: 'text_rejected'; fields: Record<string, string> }
  | { status: 'diet_mismatch' };

/** Why a write is refused before it is stored (spec 026: a published recipe's edit, AC4 and D2). */
export type RecipeGuardRefusal = Extract<
  RecipeSaveResult,
  { status: 'text_rejected' } | { status: 'diet_mismatch' }
>;

export interface RecipeSaveOptions {
  /**
   * Ingredients to keep by id when the recipe is new: a copy keeps the original's (spec 026). The
   * stored ingredients are used otherwise.
   */
  kept?: ReadonlyMap<string, RecipeIngredient>;
  /** The community recipe a new recipe copies (spec 026 D6). */
  basedOnRecipeId?: string;
  /** Checks the computed recipe before it is stored; a refusal is answered as it is. */
  guard?: (recipe: {
    name: string;
    ingredients: RecipeIngredient[];
  }) => Promise<RecipeGuardRefusal | null>;
}

/** The foods of these ids the user may read, in one language (the snapshot language of a write). */
async function foodsIn(
  deps: Pick<Deps, 'store'>,
  catalog: Catalog,
  userId: string,
  ids: readonly string[],
  locale: Locale,
): Promise<Map<string, Food>> {
  const found = await resolveFoods(deps.store, catalog, userId, ids);
  return new Map([...found].map(([id, food]) => [id, toFood(food, locale)]));
}

function toRecipe(
  food: CatalogFood,
  stored: StoredRecipe['ingredients'],
  stale: boolean,
  locale: Locale,
): Recipe {
  return {
    food: toFood(food, locale),
    servings: food.recipe?.servings ?? 1,
    totalQuantity: food.recipe?.total ?? null,
    ingredients: stored,
    stale,
  };
}

/**
 * `PUT /me/recipes/:id` (spec 020 AC13, AC14, AC16): the ingredients' snapshots and the recipe's values
 * are computed here from the foods, never taken from the client; the checks of AC11 apply.
 */
export async function saveRecipe(
  deps: Pick<Deps, 'store' | 'now'>,
  catalog: Catalog,
  userId: string,
  id: string,
  request: RecipeUpsertRequest,
  options: RecipeSaveOptions = {},
): Promise<RecipeSaveResult> {
  const stored = await deps.store.getRecipe(userId, id);
  // An id of a food that is not one of the user's recipes answers 404 before anything else (AC14);
  // another user's food is caught by the store's write.
  if (!stored && (await resolveFoods(deps.store, catalog, userId, [id])).size > 0) {
    return { status: 'not_found', fields: { id: 'not_found' } };
  }
  const kept: ReadonlyMap<string, RecipeIngredient> = stored
    ? new Map(stored.ingredients.map((i) => [i.id, i]))
    : (options.kept ?? new Map());
  const foodIds = request.ingredients.flatMap((i) => {
    if (i.kind === 'food') return [i.foodId];
    const foodId = kept.get(i.id)?.foodId;
    return foodId ? [foodId] : [];
  });
  const foods = await foodsIn(deps, catalog, userId, foodIds, request.locale);
  const built = buildRecipe(id, request, foods, kept);
  if (!built.ok) {
    const field = `ingredients.${built.index}`;
    switch (built.error) {
      case 'food_not_found':
        return { status: 'not_found', fields: { [`${field}.foodId`]: 'not_found' } };
      case 'recipe_in_recipe':
        return { status: 'recipe_in_recipe' };
      case 'serving_not_found':
        return { status: 'invalid', fields: { [`${field}.portion`]: 'serving_not_found' } };
      case 'portion_too_large':
        return { status: 'invalid', fields: { [`${field}.portion`]: 'too_big' } };
      case 'kept_not_found':
        return { status: 'invalid', fields: { [`${field}.id`]: 'not_found' } };
    }
  }
  const { problems } = checkRecipe(built.computation);
  if (problems.length > 0) {
    const fields: Record<string, string> = {};
    for (const problem of problems) {
      if (problem === 'too_concentrated') fields.totalQuantity = problem;
      else fields.servings = problem;
    }
    return { status: 'invalid', fields };
  }
  const refused = await options.guard?.({ name: request.name, ingredients: built.ingredients });
  if (refused) return refused;
  if (!stored) {
    const own = await deps.store.listCustomFoods(userId);
    if (own.length >= CUSTOM_FOOD_LIMITS.foodsMax && !own.some((f) => f.id === id)) {
      return { status: 'food_limit_reached' };
    }
  }
  const saved = await deps.store.upsertRecipe(
    userId,
    id,
    {
      name: request.name,
      unit: request.unit,
      per100g: built.computation.per100,
      servings: recipeServings(built.computation, request.servings, request.servingIds),
      recipeServings: request.servings,
      recipeTotal: request.totalQuantity,
      ingredients: built.ingredients,
      ...(options.basedOnRecipeId && !stored ? { basedOnRecipeId: options.basedOnRecipeId } : {}),
    },
    deps.now(),
  );
  if (saved === 'not_owner') return { status: 'not_found', fields: { id: 'not_found' } };
  return { status: 'saved', recipe: toRecipe(saved, built.ingredients, false, request.locale) };
}

/** `GET /me/recipes/:id` (AC16, AC17): the recipe, its ingredients and whether one of them changed. */
export async function loadRecipe(
  deps: Pick<Deps, 'store'>,
  catalog: Catalog,
  userId: string,
  id: string,
  locale: Locale,
): Promise<Recipe | null> {
  const stored = await deps.store.getRecipe(userId, id);
  if (!stored) return null;
  const ids = stored.ingredients.flatMap((i) => (i.foodId ? [i.foodId] : []));
  const foods = await foodsIn(deps, catalog, userId, ids, locale);
  return toRecipe(
    stored.food,
    stored.ingredients,
    recipeIsStale(stored.ingredients, foods),
    locale,
  );
}
