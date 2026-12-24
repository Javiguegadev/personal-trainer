import {
  MEAL_PLAN_AI_LIMITS,
  MealPlanAiResultSchema,
  WEIGHT_LIMITS,
  type Locale,
  type MemoryNote,
  type MealItem,
  type MealPlanAiOutput,
  type MealPlanAiRequest,
  type MealPlanAiResult,
  type MealPlanAiSafetyResponse,
  type MealPlanAiSlice,
  type PlannedMealItem,
  type WeightEntry,
} from '@pt/contracts';
import {
  addDays,
  canPlan,
  frequentFoodNames,
  mealPlanAiSlice,
  mealPlanFromAi,
  mealPlanAvailability,
  mealPlanInputFrom,
  readMealPlanPreference,
  withPreferenceRules,
  voiceSafetyKind,
  voiceSafetyRaisesSoftStop,
  type MealPlanAiPreferenceRead,
  type MealPlanAiRefs,
  type MealPlanInput,
  type OwnRecipe,
} from '@pt/core';
import type { AuthUser, Deps } from '../deps';
import { AiJobInvalidOutput, startAiJob, type StartAiJobResult } from './ai-jobs';
import type { DishCatalog } from './dishes';
import { listDishes } from './dishes';
import { planOf, premiumCap } from './entitlements';
import { toFood, type Catalog } from './foods';
import { memoryNotes } from './memory';
import { raiseEdSoftStop } from './safety';
import { effectiveMe, type EffectiveMe } from './targets';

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
  | 'push'
  | 'chooseMealPlan'
>;

/** At most this many own recipes are read for a plan (each is one read). */
const OWN_RECIPES_MAX = 30;

/**
 * The user's recipes with their ingredients' names (D4), as the device reads them, and whether an
 * ingredient is a food marked "Contiene alcohol" (spec 023): such a recipe is never proposed (D34).
 */
async function ownRecipesOf(
  deps: Pick<Deps, 'store'>,
  userId: string,
  locale: Locale,
  catalog: Catalog,
): Promise<OwnRecipe[]> {
  const foods = await deps.store.listCustomFoods(userId);
  const alcoholic = new Set(foods.filter((f) => f.containsAlcohol === true).map((f) => f.id));
  const hasAlcohol = (foodId: string | null) =>
    foodId !== null &&
    (alcoholic.has(foodId) || catalog.byId.get(foodId)?.containsAlcohol === true);
  const recipes = foods.filter((food) => food.origin === 'recipe').slice(0, OWN_RECIPES_MAX);
  const stored = await Promise.all(recipes.map((food) => deps.store.getRecipe(userId, food.id)));
  return stored.flatMap((recipe) =>
    recipe
      ? [
          {
            food: toFood(recipe.food, locale),
            ingredientNames: recipe.ingredients.map((ingredient) => ingredient.label),
            containsAlcohol: recipe.ingredients.some((ingredient) => hasAlcohol(ingredient.foodId)),
          },
        ]
      : [],
  );
}

/**
 * The logged items the AI menu's frequent foods are counted from (D39): only foods of the curated
 * catalog, named as the catalog names them in the locale, never a user's own food, a product read from
 * Open Food Facts, a quick add or a drink with alcohol.
 */
function curatedItems(
  items: readonly { foodId: string | null; localDate: string }[],
  catalog: Catalog,
  locale: Locale,
) {
  return items.flatMap((item) => {
    const food = item.foodId === null ? undefined : catalog.byId.get(item.foodId);
    if (!food || food.origin !== 'catalog' || food.containsAlcohol === true) return [];
    const label = locale === 'en' ? food.nameEn : food.nameEs;
    return [{ foodId: food.id, label, localDate: item.localDate }];
  });
}

/** What the plan reads besides the request (the service reads it; the eval builds it from fixtures). */
export interface MealPlanAiData {
  me: Pick<EffectiveMe, 'profile' | 'dietaryPrefs' | 'targets'>;
  weights: readonly WeightEntry[];
  dishCatalog: DishCatalog;
  catalog: Catalog;
  /** The food log from the frequent foods' window (or the plan's first day) to its last day. */
  logged: readonly MealItem[];
  planned: readonly PlannedMealItem[];
  ratings: readonly { dishId: string | null; stars: number }[];
  ownRecipes: readonly OwnRecipe[];
  /** The confirmed memories (spec 032 AC14); core keeps the ones a menu reads. */
  memories?: readonly MemoryNote[];
}

/** The plan's input with the preference's rules, and what the model sees with its refs. */
export interface MealPlanAiPrepared {
  input: MealPlanInput;
  preference: MealPlanAiPreferenceRead;
  slice: MealPlanAiSlice;
  refs: MealPlanAiRefs;
}

/**
 * The plan's input as the device builds it (`mealPlanInputFrom`), with the rules the preference names
 * (D33), and the slice for the model with the user's tastes (AC10). Null when menus are not offered.
 */
export function prepareMealPlanAi(
  request: MealPlanAiRequest,
  data: MealPlanAiData,
): MealPlanAiPrepared | null {
  const today = request.localDate;
  const start = mealPlanInputFrom(
    {
      days: request.days,
      mealsPerDay: request.mealsPerDay,
      maxPrepMinutes: request.maxPrepMinutes,
      useOwnRecipes: request.useOwnRecipes,
      seed: request.seed,
    },
    {
      today,
      profile: data.me.profile,
      dietaryPrefs: data.me.dietaryPrefs,
      targets: data.me.targets,
      weights: data.weights,
      dishes: listDishes(data.dishCatalog, data.catalog, request.locale).dishes,
      ownRecipes: data.ownRecipes,
      logged: data.logged,
      planned: data.planned,
    },
  );
  if (!start.ok) return null;
  // An allergy or a diet the preference names is a hard rule of this plan (D33).
  const preference = readMealPlanPreference(request.preference, start.input.prefs);
  const input = withPreferenceRules(start.input, preference.rules);

  const sliced = mealPlanAiSlice(input, {
    locale: request.locale,
    preference: request.preference,
    frequentFoods: frequentFoodNames(
      curatedItems(
        data.logged.filter((item) => item.localDate <= today),
        data.catalog,
        request.locale,
      ),
    ),
    memories: data.memories,
    ratings: data.ratings.flatMap((r) => (r.dishId ? [{ dishId: r.dishId, stars: r.stars }] : [])),
  });
  return sliced ? { input, preference, ...sliced } : null;
}

/**
 * The job's result from the model's answer (AC11): core checks and scales the picks. Throws
 * `AiJobInvalidOutput` when the model gave no usable pick for more than half the meals (D38).
 */
export function mealPlanAiResult(
  prepared: MealPlanAiPrepared,
  output: MealPlanAiOutput,
): MealPlanAiResult {
  const result = mealPlanFromAi(prepared.input, output, prepared.refs, prepared.preference);
  const parsed = MealPlanAiResultSchema.safeParse(result);
  if (!result || !parsed.success) throw new AiJobInvalidOutput();
  return parsed.data;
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
    const catalog = await sources.getFoodCatalog();
    const [dishCatalog, logged, planned, ratings, ownRecipes, memories] = await Promise.all([
      sources.getDishes(),
      deps.store.listMealItems(userId, frequentFrom < first ? frequentFrom : first, last),
      deps.store.listPlan(userId, first, last),
      deps.store.listUserRatings(userId),
      request.useOwnRecipes
        ? ownRecipesOf(deps, userId, request.locale, catalog)
        : Promise.resolve<OwnRecipe[]>([]),
      memoryNotes(deps, userId),
    ]);

    const prepared = prepareMealPlanAi(request, {
      me,
      weights,
      dishCatalog,
      catalog,
      logged,
      planned: planned.mealItems,
      ratings,
      ownRecipes,
      memories,
    });
    if (!prepared) return { status: 'menus_unavailable' };
    const { slice } = prepared;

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
        return mealPlanAiResult(prepared, output);
      },
    );
  };
}
