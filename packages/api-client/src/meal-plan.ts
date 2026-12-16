/**
 * What the free plan is built from (spec 025 part b): every piece comes from the offline cache or the
 * API, so the plan is built on the device, also without a connection once the pieces were fetched
 * (AC5). Nothing is written here: "Añadir al plan" is a plan change (`acceptMealPlan`) saved with
 * `useSavePlanChanges`, and its undo is that change's undo (AC8).
 */
import type {
  DishListResponse,
  Food,
  MealItem,
  MeResponse,
  PlanResponse,
  Recipe,
  WeightEntry,
} from '@pt/contracts';
import type { MealPlanSources, OwnRecipe } from '@pt/core';

/** What the hook reads of a query result. */
export interface SourceQuery<T> {
  data: T | undefined;
  isError: boolean;
  /** `paused`: waiting for a connection. */
  fetchStatus: 'fetching' | 'paused' | 'idle';
}

export type MealPlanSourcesState =
  | { status: 'ready'; sources: MealPlanSources }
  | { status: 'loading' }
  /** A piece the device never fetched, and no connection to fetch it. */
  | { status: 'offline' }
  | { status: 'error' };

export interface MealPlanQueries {
  me: SourceQuery<MeResponse>;
  dishes: SourceQuery<DishListResponse>;
  foodLog: SourceQuery<MealItem[]>;
  plan: SourceQuery<PlanResponse>;
  weights: SourceQuery<WeightEntry[]>;
  /** Null when the form does not ask for the user's recipes. */
  ownRecipes: {
    customFoods: SourceQuery<Food[]>;
    recipes: SourceQuery<Recipe>[];
  } | null;
}

/** The ids of the user's recipes among their own foods (spec 020). */
export const recipeIdsOf = (foods: readonly Food[] | undefined): string[] =>
  (foods ?? []).filter((f) => f.origin === 'recipe').map((f) => f.id);

/** A recipe with the names its allergy, diet and dislike checks read (D4). */
export const ownRecipeOf = (recipe: Recipe): OwnRecipe => ({
  food: recipe.food,
  ingredientNames: recipe.ingredients.map((i) => i.label),
});

const loading = (q: SourceQuery<unknown>) => q.data === undefined && q.fetchStatus === 'fetching';

/**
 * The state of the pieces, and the sources once every required one is there. A recipe whose
 * ingredients could not be read (an error, or never opened and no connection) is left out of the
 * plan, never guessed; the user's recipes do not hold the plan back once their list is read.
 */
export function mealPlanSourcesState(today: string, q: MealPlanQueries): MealPlanSourcesState {
  const required = [q.me, q.dishes, q.foodLog, q.plan, q.weights];
  const recipes = q.ownRecipes;
  const optional = recipes ? [recipes.customFoods, ...recipes.recipes] : [];
  if ([...required, ...optional].some(loading)) return { status: 'loading' };
  if (required.some((r) => r.data === undefined && r.isError)) return { status: 'error' };
  const { me, dishes, foodLog, plan, weights } = q;
  if (!me.data || !dishes.data || !foodLog.data || !plan.data || !weights.data) {
    return { status: 'offline' };
  }
  return {
    status: 'ready',
    sources: {
      today,
      profile: me.data.profile,
      dietaryPrefs: me.data.dietaryPrefs,
      targets: me.data.targets,
      weights: weights.data,
      dishes: dishes.data.dishes,
      ownRecipes: (recipes?.recipes ?? []).flatMap((r) => (r.data ? [ownRecipeOf(r.data)] : [])),
      logged: foodLog.data,
      planned: plan.data.mealItems,
    },
  };
}
