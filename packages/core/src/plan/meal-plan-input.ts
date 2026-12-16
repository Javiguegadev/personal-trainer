import type {
  DietaryPrefs,
  Dish,
  MacroTotals,
  MealItem,
  MealPlanRequest,
  PlannedMealItem,
  Profile,
} from '@pt/contracts';
import type { WeightPoint } from '../weight/trend';
import {
  mealPlanAvailability,
  mealPlanProfile,
  type MealPlanInput,
  type MealPlanItem,
  type OwnRecipe,
} from './meal-plan';
import { pendingPlannedItems } from './status';

/**
 * The input of the free plan from what the device holds (spec 025 part b): the profile, the targets in
 * use, the weight log, the cached dishes, the user's recipes, and the logged and planned food of the
 * plan's days. The plan is built on the device, also offline (AC5).
 */
export interface MealPlanSources {
  today: string;
  profile: Profile | null;
  dietaryPrefs: DietaryPrefs | null;
  /** The targets in use (`/me`): the nutritionist's while an override applies. */
  targets: MacroTotals | null;
  /** The weight log (the low-BMI recovery rule of the targets). */
  weights: readonly WeightPoint[];
  dishes: readonly Dish[];
  /** The user's recipes with their ingredients' names; read only when the form asks for them. */
  ownRecipes: readonly OwnRecipe[];
  /** The food log the device holds. */
  logged: readonly MealItem[];
  /** The planned meal items the device holds. */
  planned: readonly PlannedMealItem[];
}

export type MealPlanStart =
  | { ok: true; input: MealPlanInput }
  | { ok: false; reason: 'ed_soft_stop' | 'pregnancy' | 'no_targets' };

const NO_PREFS: MealPlanInput['prefs'] = {
  dietType: 'omnivore',
  allergies: [],
  dislikes: [],
  restrictions: [],
};

const macros = ({ kcal, proteinG, carbsG, fatG }: MealItem['nutrients']) => ({
  kcal,
  proteinG,
  carbsG,
  fatG,
});

/**
 * The food a plan's days already have (Assumptions): their logged items and the planned items no log
 * points at (a planned item that was logged counts once, as its log).
 */
export function mealPlanExisting(
  days: readonly string[],
  logged: readonly MealItem[],
  planned: readonly PlannedMealItem[],
): MealPlanItem[] {
  const inPlan = new Set(days);
  const pending = pendingPlannedItems(planned, logged);
  return [...logged, ...pending]
    .filter((item) => inPlan.has(item.localDate))
    .map((item) => ({
      localDate: item.localDate,
      mealType: item.mealType,
      nutrients: macros(item.nutrients),
    }));
}

/**
 * The input of `buildMealPlan` for a request of the form (AC4, AC5), or why no plan is offered:
 * `ed_soft_stop` (AC14), `pregnancy` (AC15) or no targets (a profile the targets cannot be set for).
 */
export function mealPlanInputFrom(
  request: MealPlanRequest,
  sources: MealPlanSources,
): MealPlanStart {
  const { profile, targets } = sources;
  const availability = mealPlanAvailability(
    profile?.safetyFlags ?? [],
    profile !== null && targets !== null,
  );
  if (availability !== 'ok') return { ok: false, reason: availability };
  const facts = profile ? mealPlanProfile(profile, sources.today, sources.weights) : null;
  if (!facts || !targets) return { ok: false, reason: 'no_targets' };
  const prefs = sources.dietaryPrefs;
  return {
    ok: true,
    input: {
      request,
      dishes: sources.dishes,
      ownRecipes: request.useOwnRecipes ? sources.ownRecipes : [],
      targets: {
        kcal: targets.kcal,
        proteinG: targets.proteinG,
        carbsG: targets.carbsG,
        fatG: targets.fatG,
      },
      profile: facts,
      prefs: prefs
        ? {
            dietType: prefs.dietType,
            allergies: prefs.allergies,
            dislikes: prefs.dislikes,
            restrictions: prefs.restrictions,
          }
        : NO_PREFS,
      existing: mealPlanExisting(request.days, sources.logged, sources.planned),
    },
  };
}
