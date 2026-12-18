import {
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_MEALS,
  type DishVariant,
  type Food,
  type Locale,
  type MacroTotals,
  type MealPlanAiDish,
  type MealPlanAiOutput,
  type MealPlanAiReason,
  type MealPlanAiResult,
  type MealPlanAiSlice,
} from '@pt/contracts';
import { itemNutrition } from '../food/nutrition';
import { normalizeSearchText } from '../food/search';
import {
  eligibleDishes,
  eligibleOwnRecipes,
  mealPlanOpenMeals,
  planFromPicks,
  preferredVariant,
  type MealPlanInput,
  type MealPlanPick,
} from './meal-plan';

/**
 * The AI meal plan (spec 025 part c): what the model sees (`mealPlanAiSlice`) and the plan from its
 * answer (`mealPlanFromAi`). The model only chooses dish variants by short refs; `@pt/core` checks
 * every pick against the hard rules, replaces the broken ones with the free plan's and computes every
 * number (AC11).
 */

/** The user's tastes the API reads for the model (AC10). */
export interface MealPlanAiTastes {
  locale: Locale;
  /** The form's preference text. */
  preference: string;
  /** The names of the foods the user logs most, most logged first. */
  frequentFoods: readonly string[];
  /** The user's ratings of the app's dishes (spec 026). */
  ratings: readonly { dishId: string; stars: number }[];
}

/** A ref of the slice (`d12p`, `r3`) → the food it stands for. */
export type MealPlanAiRefs = ReadonlyMap<string, string>;

const LETTER: Record<DishVariant, string> = {
  balanced: 'b',
  high_protein: 'p',
  light: 'l',
  energy: 'e',
};

/** A food's values for its first serving ("1 ración"), rounded: what the model compares. */
function perServing(food: Food): MacroTotals {
  const grams = food.servings[0]?.grams ?? 100;
  const n = itemNutrition(food.per100g, grams);
  return {
    kcal: Math.round(n.kcal),
    proteinG: Math.round(n.proteinG),
    carbsG: Math.round(n.carbsG),
    fatG: Math.round(n.fatG),
  };
}

/**
 * What the model sees (AC10), and the refs of its picks. The dishes are those the hard rules allow
 * (diet, allergies, dislikes, time, the variants of the profile: `eligibleDishes`) for the plan's meals;
 * the own recipes only when the form asks for them. Never the name, email, age, weight, allergies or
 * safety flags: the allergies and the flags have already shaped the list.
 */
export function mealPlanAiSlice(
  input: MealPlanInput,
  tastes: MealPlanAiTastes,
): { slice: MealPlanAiSlice; refs: MealPlanAiRefs } {
  const L = MEAL_PLAN_AI_LIMITS;
  const meals: readonly string[] = MEAL_PLAN_MEALS[input.request.mealsPerDay];
  const refs = new Map<string, string>();
  const dishRefs = new Map<string, string>();
  const dishes: MealPlanAiDish[] = [];
  for (const { dish, variants } of eligibleDishes(input)) {
    const mealTypes = dish.mealTypes.filter((meal) => meals.includes(meal));
    if (mealTypes.length === 0) continue;
    const ref = `d${dishes.length + 1}`;
    dishRefs.set(dish.id, ref);
    const base = dish.variants.find((v) => v.variant === 'balanced') ?? dish.variants[0];
    const ingredients = [...(base?.ingredients ?? [])]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, L.ingredientsShown)
      .map((ingredient) => ingredient.label);
    dishes.push({
      ref,
      name: dish.name,
      mealTypes,
      prepMinutes: dish.prepMinutes,
      ingredients,
      variants: variants.map((info) => {
        const variantRef = `${ref}${LETTER[info.variant]}`;
        refs.set(variantRef, info.food.id);
        return { ref: variantRef, variant: info.variant, ...perServing(info.food) };
      }),
    });
  }

  const ownRecipes = (input.request.useOwnRecipes ? eligibleOwnRecipes(input) : [])
    .filter((recipe) => recipe.food.servings.length > 0)
    .map((recipe, i) => {
      const ref = `r${i + 1}`;
      refs.set(ref, recipe.food.id);
      return { ref, name: recipe.food.name, ...perServing(recipe.food) };
    });

  // The strongest opinions first: a 5 or a 1 says more than a 3.
  const ratedDishes = tastes.ratings
    .flatMap((rating) => {
      const ref = dishRefs.get(rating.dishId);
      return ref ? [{ ref, stars: rating.stars }] : [];
    })
    .sort((a, b) => Math.abs(b.stars - 3) - Math.abs(a.stars - 3) || b.stars - a.stars)
    .slice(0, L.ratedDishes);

  const slice: MealPlanAiSlice = {
    locale: tastes.locale,
    targets: {
      kcal: Math.round(input.targets.kcal),
      proteinG: Math.round(input.targets.proteinG),
      carbsG: Math.round(input.targets.carbsG),
      fatG: Math.round(input.targets.fatG),
    },
    days: mealPlanOpenMeals(input).map((day) => ({ date: day.localDate, meals: day.meals })),
    preferredVariant: preferredVariant(input.profile),
    maxPrepMinutes: input.request.maxPrepMinutes,
    preference: tastes.preference.trim(),
    dislikes: [...input.prefs.dislikes],
    frequentFoods: tastes.frequentFoods.slice(0, L.frequentFoods),
    ratedDishes,
    dishes,
    ownRecipes,
  };
  return { slice, refs };
}

/**
 * Words of a weight-loss promise (AC16) the reasons never carry, without accents. A reason with a
 * number is dropped too: the model never states a number, `@pt/core` computes them.
 */
const PROMISE_WORDS = [
  'adelgaz',
  'perder peso',
  'pierdas peso',
  'bajar de peso',
  'bajes de peso',
  'kilo',
  'quemar',
  'quema grasa',
  'deficit',
  'lose weight',
  'losing weight',
  'weight loss',
  'slim',
  'burn',
  'detox',
  'depura',
].map(normalizeSearchText);

/**
 * A day's reason as the preview shows it (AC10, AC16): tidied and cut at a word to `reasonMax`; null
 * when it is empty, has a number or reads as a weight-loss promise.
 */
export function screenMealPlanReason(text: string): string | null {
  const tidy = text.replace(/\s+/g, ' ').trim();
  if (tidy.length === 0 || /\d/.test(tidy)) return null;
  const plain = ` ${normalizeSearchText(tidy)} `;
  if (PROMISE_WORDS.some((word) => plain.includes(word))) return null;
  if (tidy.length <= MEAL_PLAN_AI_LIMITS.reasonMax) return tidy;
  const cut = tidy.slice(0, MEAL_PLAN_AI_LIMITS.reasonMax + 1);
  const space = cut.lastIndexOf(' ');
  const out = (space > 0 ? cut.slice(0, space) : cut.slice(0, -1)).replace(/[\s,;:]+$/, '');
  return out.length > 0 ? out : null;
}

/**
 * The result of a `meal_plan` job from the model's answer (AC10, AC11): a pick per open meal of a
 * requested day (the first one when the model gives two; refs it did not get are no pick), the plan
 * from `planFromPicks`, and one screened reason per day.
 */
export function mealPlanFromAi(
  input: MealPlanInput,
  output: MealPlanAiOutput,
  refs: MealPlanAiRefs,
): MealPlanAiResult {
  const open = mealPlanOpenMeals(input);
  const picks: MealPlanPick[] = [];
  const reasons: MealPlanAiReason[] = [];
  for (const day of output.days) {
    const openDay = open.find((d) => d.localDate === day.date.trim());
    if (!openDay) continue;
    const localDate = openDay.localDate;
    for (const meal of day.meals) {
      if (!openDay.meals.some((m) => m.mealType === meal.mealType)) continue;
      if (picks.some((p) => p.localDate === localDate && p.mealType === meal.mealType)) continue;
      const foodId = refs.get(meal.ref.trim());
      if (foodId) picks.push({ localDate, mealType: meal.mealType, foodId });
    }
    const text = screenMealPlanReason(day.reason);
    if (text && !reasons.some((r) => r.localDate === localDate)) {
      reasons.push({ localDate, text });
    }
  }
  const { plan, replaced } = planFromPicks(input, picks);
  const planned = new Set(plan.days.map((d) => d.localDate));
  return {
    request: input.request,
    plan,
    reasons: reasons
      .filter((r) => planned.has(r.localDate))
      .sort((a, b) => a.localDate.localeCompare(b.localDate)),
    replaced,
  };
}

/**
 * The names of the foods the user logs most (AC10's tastes): logged items of catalog or own foods
 * (quick adds have no food), counted by food, most logged first, ties by the most recent; each with
 * its latest name.
 */
export function frequentFoodNames(
  items: readonly { foodId: string | null; label: string; localDate: string }[],
  limit: number = MEAL_PLAN_AI_LIMITS.frequentFoods,
): string[] {
  const byFood = new Map<string, { count: number; last: string; label: string }>();
  for (const item of items) {
    if (item.foodId === null) continue;
    const seen = byFood.get(item.foodId);
    if (!seen) {
      byFood.set(item.foodId, { count: 1, last: item.localDate, label: item.label });
      continue;
    }
    seen.count++;
    if (item.localDate >= seen.last) {
      seen.last = item.localDate;
      seen.label = item.label;
    }
  }
  const names = [...byFood.values()]
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .map((food) => food.label.trim())
    .filter((label) => label.length > 0);
  return [...new Set(names)].slice(0, limit);
}
