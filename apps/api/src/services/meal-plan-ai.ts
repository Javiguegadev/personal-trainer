import {
  MEAL_PLAN_AI_LIMITS,
  MealPlanAiResultSchema,
  WEIGHT_LIMITS,
  type Locale,
  type MealPlanAiRequest,
  type MealPlanAiSafetyResponse,
  type MealPlanRequest,
} from '@pt/contracts';
import {
  addDays,
  canPlan,
  frequentFoodNames,
  mealPlanAiSlice,
  mealPlanFromAi,
  mealPlanAvailability,
  mealPlanInputFrom,
  voiceSafetyKind,
  voiceSafetyRaisesSoftStop,
  type OwnRecipe,
} from '@pt/core';
import type { AuthUser, Deps } from '../deps';
import { AiJobInvalidOutput, startAiJob, type StartAiJobResult } from './ai-jobs';
import type { DishCatalog } from './dishes';
import { listDishes } from './dishes';
import { planOf, premiumCap } from './entitlements';
import { toFood, type Catalog } from './foods';
import { raiseEdSoftStop } from './safety';
import { effectiveMe } from './targets';

/**
 * The AI meal plan (spec 025 part c): `POST /me/meal-plans/ai` checks the plan, the profile and the
 * preference, builds the plan's input on the server as the device does (`mealPlanInputFrom`), and
 * starts a `meal_plan` job (spec 028) whose work asks Claude for the dish versions and lets `@pt/core`
 * check and scale them (AC11).
 */
export type MealPlanAiStart =
  | StartAiJobResult
  /** 200: the preference has a safety term (spec 021 D8); no job, no use of the cap. */
  | { status: 'safety'; response: MealPlanAiSafetyResponse }
  /** 403 `menus_unavailable`: `ed_soft_stop`, `pregnancy`, or no targets (AC14, AC15). */
  | { status: 'menus_unavailable' }
  /** 400: a day out of the plan horizon from the device's date. */
  | { status: 'invalid_days' };

type MealPlanAiDeps = Pick<
  Deps,
  | 'store'
  | 'now'
  | 'premiumAiAccess'
  | 'aiDailyBudgetUsd'
  | 'monitor'
  | 'background'
  | 'chooseMealPlan'
>;

/** At most this many own recipes are read for a plan (each is one read). */
const OWN_RECIPES_MAX = 30;

/** The user's recipes with their ingredients' names (D4), as the device reads them. */
async function ownRecipesOf(
  deps: Pick<Deps, 'store'>,
  userId: string,
  locale: Locale,
): Promise<OwnRecipe[]> {
  const foods = await deps.store.listCustomFoods(userId);
  const recipes = foods.filter((food) => food.origin === 'recipe').slice(0, OWN_RECIPES_MAX);
  const stored = await Promise.all(recipes.map((food) => deps.store.getRecipe(userId, food.id)));
  return stored.flatMap((recipe) =>
    recipe
      ? [
          {
            food: toFood(recipe.food, locale),
            ingredientNames: recipe.ingredients.map((ingredient) => ingredient.label),
          },
        ]
      : [],
  );
}

export function createMealPlanAi(
  deps: MealPlanAiDeps,
  sources: { getFoodCatalog: () => Promise<Catalog>; getDishes: () => Promise<DishCatalog> },
) {
  return async function startMealPlanAi(
    user: AuthUser,
    request: MealPlanAiRequest,
  ): Promise<MealPlanAiStart> {
    const { userId } = user;
    // Spec 028 AC9: a plan without the feature is 403 before anything else.
    const plan = await planOf(deps, user);
    if ((await premiumCap(deps, userId, plan, 'meal_plan')).cap === 0) {
      return { status: 'not_entitled' };
    }

    const today = request.localDate;
    if (!request.days.every((day) => canPlan(day, today))) return { status: 'invalid_days' };
    const days = [...request.days].sort();
    const first = days[0] ?? today;
    const last = days[days.length - 1] ?? today;

    const me = await effectiveMe(deps, userId);
    const flags = me.profile?.safetyFlags ?? [];
    if (mealPlanAvailability(flags, me.profile !== null && me.targets !== null) !== 'ok') {
      return { status: 'menus_unavailable' };
    }
    const weights = await deps.store.listWeights(
      userId,
      addDays(today, -(WEIGHT_LIMITS.listDaysMax - 1)),
      today,
    );

    // A preference with a safety term gets the assistant's fixed reply and no job (spec 021 D8). The
    // check runs before the cap, so it never spends a use (spec 028 Safety).
    const termKind = voiceSafetyKind(request.preference);
    if (termKind) {
      const flagsChanged = voiceSafetyRaisesSoftStop(termKind)
        ? await raiseEdSoftStop(deps, userId, today, weights)
        : false;
      return { status: 'safety', response: { status: 'safety', kind: termKind, flagsChanged } };
    }

    const frequentFrom = addDays(today, -(MEAL_PLAN_AI_LIMITS.frequentFoodsDays - 1));
    const [catalog, dishCatalog, logged, planned, ratings, ownRecipes] = await Promise.all([
      sources.getFoodCatalog(),
      sources.getDishes(),
      deps.store.listMealItems(userId, frequentFrom < first ? frequentFrom : first, last),
      deps.store.listPlan(userId, first, last),
      deps.store.listUserRatings(userId),
      request.useOwnRecipes
        ? ownRecipesOf(deps, userId, request.locale)
        : Promise.resolve<OwnRecipe[]>([]),
    ]);

    const planRequest: MealPlanRequest = {
      days: request.days,
      mealsPerDay: request.mealsPerDay,
      maxPrepMinutes: request.maxPrepMinutes,
      useOwnRecipes: request.useOwnRecipes,
      seed: request.seed,
    };
    const start = mealPlanInputFrom(planRequest, {
      today,
      profile: me.profile,
      dietaryPrefs: me.dietaryPrefs,
      targets: me.targets,
      weights,
      dishes: listDishes(dishCatalog, catalog, request.locale).dishes,
      ownRecipes,
      logged,
      planned: planned.mealItems,
    });
    if (!start.ok) return { status: 'menus_unavailable' };
    const { input } = start;

    const { slice, refs } = mealPlanAiSlice(input, {
      locale: request.locale,
      preference: request.preference,
      frequentFoods: frequentFoodNames(logged.filter((item) => item.localDate <= today)),
      ratings: ratings.flatMap((r) => (r.dishId ? [{ dishId: r.dishId, stars: r.stars }] : [])),
    });

    const { clientRequestId, ...asked } = request;
    return startAiJob(
      deps,
      user,
      'meal_plan',
      { clientRequestId, input: asked, snapshot: slice },
      async (context) => {
        await context.setStep('choosing');
        const { output, usage } = await deps.chooseMealPlan({ slice, signal: context.signal });
        await context.recordCall(usage);
        await context.setStep('checking');
        const parsed = MealPlanAiResultSchema.safeParse(mealPlanFromAi(input, output, refs));
        if (!parsed.success) throw new AiJobInvalidOutput();
        return parsed.data;
      },
    );
  };
}
