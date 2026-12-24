import type {
  CoachNutrient,
  CoachSearchFoodsInput,
  DietaryPrefs,
  DietOrigin,
  FoodOrigin,
  Locale,
  Nutrients,
  QuantityUnit,
  SafetyFlag,
} from '@pt/contracts';
import { namesAlcohol } from '../food/alcohol';
import { euAllergensOf, nameAllergens, namesFitDiet } from '../food/allergens';
import { itemNutrition } from '../food/nutrition';
import { buildFoodSearchIndex, normalizeSearchText, searchFoods } from '../food/search';
import { dietsFor } from '../plan/dish-check';
import { dietaryRules, namesBreakRules, type DietaryRules } from '../plan/meal-plan';
import { coachOffered } from './offered';

export const COACH_FOOD_RULES = {
  /** Foods one `search_foods` call gives: the model names three at most. */
  results: 8,
  /** Of the best ones for protein, how many of the same origin (plant, meat, fish, dairy and egg). */
  perOrigin: 3,
} as const;

/** A catalog food as the coach's search reads it. */
export interface CoachFoodEntry {
  id: string;
  origin: FoodOrigin;
  nameEs: string;
  nameEn: string;
  synonymsEs: readonly string[];
  popularity: number;
  per100g: Nutrients;
  unit: QuantityUnit;
  /** In the user's locale, most common first. */
  servings: readonly { label: string; grams: number }[];
  /** Allergens and traces as Open Food Facts tags; complete only when `allergensCurated`. */
  allergens: readonly string[];
  allergensCurated: boolean;
  dietOrigin: DietOrigin | null;
  containsAlcohol: boolean;
}

export interface CoachFoodSearchInput {
  catalog: readonly CoachFoodEntry[];
  prefs: Pick<DietaryPrefs, 'dietType' | 'allergies' | 'dislikes' | 'restrictions'> | null;
  flags: readonly SafetyFlag[];
  locale: Locale;
}

export interface CoachFood {
  id: string;
  name: string;
  unit: QuantityUnit;
  /** Per 100 g, or per 100 ml when `unit` is `ml`. */
  per100: Nutrients;
  /** The most common serving with its values; null for a food without one. */
  serving: { label: string; quantity: number; nutrients: Nutrients } | null;
}

export interface CoachFoodResults {
  /** `not_available`: this ranking is not given to this person, or their preferences are not known. */
  status: 'ok' | 'not_available';
  /**
   * Something the person typed ("cítricos", another diet) was checked by name only: the answer must ask
   * them to check the food.
   */
  unchecked: boolean;
  foods: CoachFood[];
}

export type CoachDietaryPrefs = NonNullable<CoachFoodSearchInput['prefs']>;
type Prefs = CoachDietaryPrefs;

/** Typed restrictions that leave out all meat: the catalog does not know how an animal was killed. */
const NO_MEAT = /\b(halal|kosher|casher|vaca|vacuno|beef|cow)\b/;
const KOSHER = /\b(kosher|casher)\b/;
const TYPED_DIETS: readonly [RegExp, DietaryRules['diet']][] = [
  [/\bvegan[oa]?s?\b/, 'vegan'],
  [/\bvegetarian[oa]?s?\b/, 'vegetarian'],
  [/\bpesc[ae]t?[ae]rian[oa]?s?\b/, 'pescatarian'],
];
const STRICTNESS: readonly DietaryRules['diet'][] = [
  'omnivore',
  'other',
  'pescatarian',
  'vegetarian',
  'vegan',
];
const stricter = (a: DietaryRules['diet'], b: DietaryRules['diet']) =>
  STRICTNESS.indexOf(a) >= STRICTNESS.indexOf(b) ? a : b;

/** The rules of the profile, where a typed restriction ("sin gluten", "no cerdo") counts as an allergy. */
export function coachDietaryRules(prefs: Prefs): DietaryRules {
  const rules = dietaryRules({ ...prefs, allergies: [...prefs.allergies, ...prefs.restrictions] });
  let { diet } = rules;
  const tags = new Set(rules.tags);
  for (const restriction of prefs.restrictions.map(normalizeSearchText)) {
    if (NO_MEAT.test(restriction)) diet = stricter(diet, 'pescatarian');
    if (KOSHER.test(restriction)) tags.add('en:crustaceans').add('en:molluscs');
    for (const [said, typed] of TYPED_DIETS) {
      if (said.test(restriction)) diet = stricter(diet, typed);
    }
  }
  return { ...rules, diet, tags: [...tags] };
}

const anyDiet = (rules: DietaryRules) => rules.diet === 'omnivore' || rules.diet === 'other';

/** Not for a minor (caffeine) nor with a medical condition. */
const ENERGY_DRINK = /\b(bebidas? energeticas?|energy drinks?)\b/;

/**
 * Whether a food fits (AC8). With an allergy, a diet or a dislike only curated foods do: the tags of the
 * others are not complete, and a dish's name does not say everything it has.
 */
function fits(food: CoachFoodEntry, rules: DietaryRules, flags: readonly SafetyFlag[]): boolean {
  const names = [food.nameEs, food.nameEn, ...food.synonymsEs];
  if (food.origin !== 'catalog' || food.containsAlcohol || names.some(namesAlcohol)) return false;
  if (
    (flags.includes('teen_limited') || flags.includes('medical_condition')) &&
    names.some((name) => ENERGY_DRINK.test(normalizeSearchText(name)))
  ) {
    return false;
  }
  if (namesBreakRules(names, rules)) return false;
  const strict =
    rules.tags.length > 0 ||
    rules.byName.length > 0 ||
    rules.dislikes.length > 0 ||
    !anyDiet(rules);
  if (!strict) return true;
  if (!food.allergensCurated || food.dietOrigin === null) return false;
  const tags = [
    ...euAllergensOf(food.allergens),
    ...nameAllergens(food.nameEs),
    ...nameAllergens(food.nameEn),
  ];
  if (tags.some((tag) => rules.tags.includes(tag))) return false;
  const { diet } = rules;
  if (diet === 'omnivore' || diet === 'other') return true;
  return dietsFor([food.dietOrigin]).includes(diet) && namesFitDiet([food.nameEs], diet);
}

const amount = (n: Nutrients, nutrient: CoachNutrient): number =>
  nutrient === 'protein' ? n.proteinG : nutrient === 'fiber' ? (n.fiberG ?? 0) : n.carbsG;

/**
 * Whether a food is a source of the nutrient worth naming: the EU nutrition claims for protein (12 % of
 * the energy) and fibre (3 g per 100 g), and half of the energy for carbohydrates.
 */
function isSource(n: Nutrients, nutrient: CoachNutrient): boolean {
  if (nutrient === 'fiber') return (n.fiberG ?? 0) >= 3;
  if (n.kcal <= 0) return false;
  return nutrient === 'protein'
    ? (n.proteinG * 4) / n.kcal >= 0.12
    : (n.carbsG * 4) / n.kcal >= 0.5;
}

/**
 * The foods the coach may name (spec 033 AC8): by name, or the best ones for a nutrient by what a usual
 * serving has. The best ones come from the curated foods only: everyday ingredients, whose tags are
 * complete. With a medical condition nothing is ranked: the menus leave out their high-protein
 * versions for the same reason (spec 025 D6).
 */
export function coachFoodSearch(
  request: CoachSearchFoodsInput,
  input: CoachFoodSearchInput,
): CoachFoodResults {
  const { query, nutrient } = request;
  const { flags, locale, prefs } = input;
  const ranked = nutrient != null;
  if (!coachOffered(flags) || prefs === null || (ranked && flags.includes('medical_condition'))) {
    return { status: 'not_available', unchecked: false, foods: [] };
  }
  const rules = coachDietaryRules(prefs);
  let foods = input.catalog.filter((food) => fits(food, rules, flags));

  if (query != null) {
    const byId = new Map(foods.map((food) => [food.id, food]));
    const limit = nutrient == null ? COACH_FOOD_RULES.results : COACH_FOOD_RULES.results * 3;
    foods = searchFoods(buildFoodSearchIndex(foods), query, locale, limit).map((id) =>
      byId.get(id)!,
    );
  }
  if (nutrient != null) {
    const perServing = (food: CoachFoodEntry) =>
      amount(food.per100g, nutrient) * ((food.servings[0]?.grams ?? 0) / 100);
    foods = foods
      .filter((food) => query != null || food.dietOrigin !== null)
      .filter((food) => isSource(food.per100g, nutrient))
      .sort((a, b) => perServing(b) - perServing(a) || a.nameEs.localeCompare(b.nameEs));
    // Protein has many cuts of meat and fish at the top: a few of each origin first, then the rest.
    if (query == null && nutrient === 'protein') {
      const seen = new Map<DietOrigin | null, number>();
      const later: CoachFoodEntry[] = [];
      const firstOnes = foods.filter((food) => {
        const count = (seen.get(food.dietOrigin) ?? 0) + 1;
        seen.set(food.dietOrigin, count);
        if (count > COACH_FOOD_RULES.perOrigin) later.push(food);
        return count <= COACH_FOOD_RULES.perOrigin;
      });
      foods = [...firstOnes, ...later];
    }
  }

  return {
    status: 'ok',
    unchecked: rules.byName.length > 0 || rules.diet === 'other',
    foods: foods.slice(0, COACH_FOOD_RULES.results).map((food) => {
      const serving = food.servings[0];
      return {
        id: food.id,
        name: locale === 'en' ? food.nameEn : food.nameEs,
        unit: food.unit,
        per100: food.per100g,
        serving: serving
          ? {
              label: serving.label,
              quantity: serving.grams,
              nutrients: itemNutrition(food.per100g, serving.grams),
            }
          : null,
      };
    }),
  };
}
