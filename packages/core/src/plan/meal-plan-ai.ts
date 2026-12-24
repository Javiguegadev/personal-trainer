import {
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_MEALS,
  type DishVariant,
  type Food,
  type Locale,
  type MacroTotals,
  type MealPlanAiDish,
  type MealPlanAiOutput,
  type MealPlanAiPreferenceRules,
  type MealPlanAiReason,
  type MealPlanAiResult,
  type MealPlanAiSlice,
  type MemoryNote,
} from '@pt/contracts';
import { hasAssistantBlockedTerm } from '../assistant/safety';
import { namesAlcohol } from '../food/alcohol';
import { allergyTags } from '../food/allergens';
import { hasCompensationTerm } from '../food/feedback';
import { itemNutrition } from '../food/nutrition';
import { normalizeSearchText } from '../food/search';
import { memoriesFor } from '../memory/screen';
import {
  eligibleDishes,
  eligibleOwnRecipes,
  mealPlanOffered,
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
  /** The active memories (spec 032); none when the switch is off. */
  memories?: readonly MemoryNote[];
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
 * safety flags: the allergies and the flags have already shaped the list, and a dislike that names an
 * allergen is left out (D39). Null when menus are not offered (`ed_soft_stop`, `pregnancy`, D14): no
 * data leaves for the model.
 */
export function mealPlanAiSlice(
  input: MealPlanInput,
  tastes: MealPlanAiTastes,
): { slice: MealPlanAiSlice; refs: MealPlanAiRefs } | null {
  if (!mealPlanOffered(input)) return null;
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
    memories: memoriesFor('meal_plan', tastes.memories ?? [], input.profile.flags),
    dislikes: input.prefs.dislikes.filter((dislike) => allergyTags([dislike]).tags.length === 0),
    frequentFoods: tastes.frequentFoods.slice(0, L.frequentFoods),
    ratedDishes,
    dishes,
    ownRecipes,
  };
  return { slice, refs };
}

/**
 * What a day's reason never says (AC16, D38), on top of the reviewed lists of spec 008 (compensation)
 * and spec 015 (the assistant's blocked terms): weight and body, energy and burning, purity, morality,
 * appetite, health claims (Reg. 1924/2006) and number words. Broad on purpose: a dropped reason only
 * costs its line. Read on the text without accents, in lower case.
 */
const REASON_BLOCKED: readonly RegExp[] = [
  // Weight ("a pesar de" is "despite").
  /\bpeso\b|(?<!\ba )\bpesar|\bweigh|\bkilo|\bpound|\blbs?\b|\badelgaz|\bperder\b/,
  // Body.
  /\bengord|\bgord[oa]s?\b|\bobes|\bsobrepeso|\bfigura\b|\blinea\b|\bsilueta|\btalla\b|\btripa|\bbarriga|\bvientre|\babdom|\bcintura|\bmichelin|\bceluli|\btonific|\bbikini|\bbody\b|\bbelly|\bwaist|\bskinny|\bthin\b|\btoned?\b|\bshred|\blean\b|\bfat\b|\bslim/,
  // Energy and burning.
  /\bcalori|\bkcal\b|\bgrasa|\bquem|\bburn|\bdeficit|\bayun|\bfasting\b/,
  // Purity.
  /\bdetox|\bdepura|\bdesintox|\bcleanse|\btoxin|\bpurif/,
  // Morality.
  /\bculpa|\bguilt|\bremordim|\bpecad|\bpermitid|\bprohibid|\btrampa|\bcheat|\bcapricho|\bpremio|\brecompens|\bmerec|\bearn|\bdeserv|\breward|\btreat|\bindulg|\blimpi|\bclean\b|\bbasura|\bjunk|\bcomida real|\brealfood/,
  // Appetite.
  /\bhambre|\bapetit|\bsaci|\bantojo|\bansiedad|\bhunger|\bappetite|\bcraving/,
  // Health claims.
  /\bcura\b|\bcurar|\bpreven|\bprevent|\binmun|\bimmun|\bdefensas|inflam|\bantioxid|\bcolesterol|\bcholesterol|\bdiabet|\bgluc|\binsulin|\bhipertens|\bblood (pressure|sugar)|\bmetabol|\bhormon|\bintestin|\bgut\b|\bheal|\bcures?\b|\bboost|\bsaludabl|\bdigest/,
  // Number words: the model never states an amount.
  /\bmil\b|\bcien\b|\bdoble\b|\bmitad\b|\bdouble\b|\bhalf\b|\btriple\b/,
  // Number words from two (eval 2026-12-21: "cinco minutos", "ten-minute"); "un" and "one" stay.
  /\b(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cuarenta|cincuenta|sesenta)\b/,
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty)\b/,
  // "Light" reads as fewer calories (eval 2026-12-21; the light version is the app's word, not the reason's).
  /\blight\b|\bliger[oa]s?\b/,
];

/**
 * A day's reason as the preview shows it (AC10, AC16): tidied and cut at a word to `reasonMax`; null
 * when it is empty, has a number or says anything of `REASON_BLOCKED` or the reviewed lists (D38).
 */
export function screenMealPlanReason(text: string): string | null {
  const tidy = text.replace(/\s+/g, ' ').trim();
  if (tidy.length === 0 || /\d/.test(tidy)) return null;
  if (hasCompensationTerm(tidy) || hasAssistantBlockedTerm(tidy)) return null;
  const plain = normalizeSearchText(tidy);
  if (REASON_BLOCKED.some((term) => term.test(plain))) return null;
  if (tidy.length <= MEAL_PLAN_AI_LIMITS.reasonMax) return tidy;
  const cut = tidy.slice(0, MEAL_PLAN_AI_LIMITS.reasonMax + 1);
  const space = cut.lastIndexOf(' ');
  const out = (space > 0 ? cut.slice(0, space) : cut.slice(0, -1)).replace(/[\s,;:]+$/, '');
  return out.length > 0 ? out : null;
}

/** What the preference says besides the taste (D33, D36), carried by the result. */
export interface MealPlanAiPreferenceRead {
  rules: MealPlanAiPreferenceRules;
  restrictionAsked: boolean;
}

/**
 * The result of a `meal_plan` job from the model's answer (AC10, AC11): a pick per open meal of a
 * requested day (the first one when the model gives two; refs it did not get are no pick), the plan
 * from `planFromPicks`, and one screened reason per day whose slots are all the model's (D38). Null
 * when the model gave no usable pick for more than half the open meals: an invalid answer (AC12), so
 * the app shows the free plan.
 */
export function mealPlanFromAi(
  input: MealPlanInput,
  output: MealPlanAiOutput,
  refs: MealPlanAiRefs,
  preference: MealPlanAiPreferenceRead,
): MealPlanAiResult | null {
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
  const { plan, replaced, refused, changedDays } = planFromPicks(input, picks);
  const openMeals = open.reduce((n, day) => n + day.meals.length, 0);
  if (openMeals > 0 && refused * 2 > openMeals) return null;
  const kept = new Set(plan.days.map((d) => d.localDate).filter((d) => !changedDays.includes(d)));
  return {
    request: input.request,
    plan,
    reasons: reasons
      .filter((r) => kept.has(r.localDate))
      .sort((a, b) => a.localDate.localeCompare(b.localDate)),
    replaced,
    preferenceRules: preference.rules,
    restrictionAsked: preference.restrictionAsked,
  };
}

/**
 * Names the AI menu never reads among the frequent foods (D39): they would tell an allergy or a
 * condition the slice withholds ("Pan sin gluten", "Leche sin lactosa", a medical nutrition drink) or
 * name a drink with alcohol.
 */
const FREQUENT_FOOD_WITHHELD: readonly RegExp[] = [
  /\bsin (gluten|lactosa|huevo|frutos secos|leche)\b/,
  /\b0 ?(lactosa|gluten)\b/,
  /\b(gluten|lactose|dairy|nut|egg) free\b/,
  /\bceliac|\bdiabet|\brenal\b|\bkidney/,
  /\bfortimel|\bensure\b|\bmeritene|\bresource\b|\bfresubin|\bnutridrink|\bglucerna|\bcubitan|\brenilon|\bnepro\b|\bdiasip|\bpeptamen|\bthickenup|\bespesante/,
];

/** Whether a food's name tells an allergy or a condition (D39). */
export function withheldFoodName(name: string): boolean {
  const plain = normalizeSearchText(name);
  return FREQUENT_FOOD_WITHHELD.some((term) => term.test(plain));
}

/**
 * The names of the foods the user logs most (AC10's tastes): logged items of foods (quick adds have
 * none), counted by food, most logged first, ties by the most recent; each with its latest name. The
 * caller passes only the curated catalog's foods (D39); names that tell an allergy, a condition or
 * alcohol are left out here.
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
    .filter((label) => label.length > 0 && !namesAlcohol(label))
    .filter((label) => !withheldFoodName(label));
  return [...new Set(names)].slice(0, limit);
}
