import {
  DISH_VARIANTS,
  EU_ALLERGENS,
  MEAL_PLAN_LIMITS,
  MEAL_PLAN_MEALS,
  MEAL_TYPES,
  type DietType,
  type DietaryPrefs,
  type Dish,
  type DishVariant,
  type EuAllergen,
  type Food,
  type Goal,
  type MacroTotals,
  type MealPlan,
  type MealPlanDay,
  type MealPlanMiss,
  type MealPlanNote,
  type MealPlanRequest,
  type MealPlanSlot,
  type MealType,
  type Nutrients,
  type PlanContainer,
  type PlannedMealItem,
  type Profile,
  type SafetyFlag,
  type TrainingFocus,
} from '@pt/contracts';
import { addDays } from '../dates';
import { namesAlcohol } from '../food/alcohol';
import {
  allergyGroups,
  allergyTags,
  dislikedGroup,
  mentionsAllergy,
  mentionsDislike,
  nameAllergens,
  namesFitDiet,
} from '../food/allergens';
import { itemNutrition } from '../food/nutrition';
import { referenceWeightKg } from '../nutrition/focus';
import { ENERGY_RULES, blocksDecrease, energyBasis } from '../nutrition/targets';
import { storedProfileContext } from '../profile/evaluate';
import type { WeightPoint } from '../weight/trend';
import type { PlanChanges } from './changes';
import { menuContainer } from './containers';
import { plannedMealItemFromUpsert } from './items';

/**
 * The free meal plan (spec 025 part b): `@pt/core` fills the empty meals of the chosen days with dishes
 * of the catalog (and, if asked, the user's own recipes), within the hard rules (diet, allergies,
 * dislikes, time), the variety rules and the day's tolerances. Deterministic: the same input and seed
 * give the same plan (AC6). Nothing here writes; `acceptMealPlan` returns the planner's change.
 */

// ── Inputs ────────────────────────────────────────────────────────────────────────────────────────

/** A recipe of the user's (spec 020) with the names of its ingredients, for the name checks (D4). */
export interface OwnRecipe {
  food: Food;
  ingredientNames: readonly string[];
  /** An ingredient is a food marked "Contiene alcohol" (spec 023), when the caller knows it (D34). */
  containsAlcohol?: boolean;
}

/** A logged or planned item of a plan's day: it is kept and counted (Assumptions). */
export interface MealPlanItem {
  localDate: string;
  mealType: MealType;
  nutrients: Pick<Nutrients, 'kcal' | 'proteinG' | 'carbsG' | 'fatG'>;
}

/** What the plan reads of the profile (`mealPlanProfile`). */
export interface MealPlanProfile {
  /** The goal safety rules applied (spec 001), never the requested one. */
  appliedGoal: Goal;
  trainingFocus: TrainingFocus | null;
  flags: readonly SafetyFlag[];
  /** The calorie floor: `max(BMR, the floor by sex)`. */
  floorKcal: number;
  /** The targets' fat minimum (0.6 g/kg of the reference weight). */
  fatMinG: number;
}

export interface MealPlanInput {
  request: MealPlanRequest;
  dishes: readonly Dish[];
  /** Read only with `request.useOwnRecipes`. */
  ownRecipes: readonly OwnRecipe[];
  /** The targets in use, the same every day. */
  targets: MacroTotals;
  profile: MealPlanProfile;
  prefs: Pick<DietaryPrefs, 'dietType' | 'allergies' | 'dislikes' | 'restrictions'>;
  /** The logged and planned items of the plan's days. */
  existing: readonly MealPlanItem[];
}

// ── Availability and profile ──────────────────────────────────────────────────────────────────────

/**
 * Why "Proponer menú" is not offered (AC14, AC15), or `ok`: never with `ed_soft_stop`, never with
 * `pregnancy` (no targets), never without targets.
 */
export function mealPlanAvailability(
  flags: readonly SafetyFlag[],
  hasTargets: boolean,
): 'ok' | 'ed_soft_stop' | 'pregnancy' | 'no_targets' {
  if (flags.includes('ed_soft_stop')) return 'ed_soft_stop';
  if (flags.includes('pregnancy')) return 'pregnancy';
  return hasTargets ? 'ok' : 'no_targets';
}

/** The profile facts the plan needs, from the stored profile; null when targets cannot be set. */
export function mealPlanProfile(
  profile: Profile,
  today: string,
  weights: readonly WeightPoint[] = [],
): MealPlanProfile | null {
  const { jobActivity } = profile;
  if (jobActivity === null) return null;
  const context = storedProfileContext({ ...profile, jobActivity }, today, weights);
  if (!context || !context.safety.targetsAllowed) return null;
  const { safety, snapshot } = context;
  const { floor } = energyBasis(snapshot, safety);
  return {
    appliedGoal: safety.appliedGoal,
    trainingFocus: snapshot.training.focus,
    flags: safety.flags,
    floorKcal: Math.ceil(floor),
    fatMinG: Math.ceil(
      ENERGY_RULES.fatMinGPerKg * referenceWeightKg(profile.heightCm, profile.weightKg),
    ),
  };
}

/**
 * The variant the plan prefers (Assumptions, AC15): `balanced` with a medical condition or for a
 * minor; `high_protein` for a hypertrophy or strength focus; else `light` to lose and `energy` to gain.
 */
export function preferredVariant(
  profile: Pick<MealPlanProfile, 'appliedGoal' | 'trainingFocus' | 'flags'>,
): DishVariant {
  if (profile.flags.includes('medical_condition') || profile.flags.includes('teen_limited')) {
    return 'balanced';
  }
  if (profile.trainingFocus === 'hypertrophy' || profile.trainingFocus === 'strength') {
    return 'high_protein';
  }
  if (profile.appliedGoal === 'lose') return 'light';
  if (profile.appliedGoal === 'gain') return 'energy';
  return 'balanced';
}

/**
 * Variants the plan never uses (D6): `light` for a profile that gets no deficit (a minor, a low BMI
 * or target BMI: `NO_DECREASE_FLAGS`), `high_protein` with a medical condition (kidney disease may
 * need less protein).
 */
function excludedVariants(flags: readonly SafetyFlag[]): DishVariant[] {
  const out: DishVariant[] = [];
  if (blocksDecrease(flags)) out.push('light');
  if (flags.includes('medical_condition')) out.push('high_protein');
  return out;
}

/** Never a plan with `ed_soft_stop` or `pregnancy`, whoever calls (AC14, AC15, D14). */
export const mealPlanOffered = (input: Pick<MealPlanInput, 'profile'>) =>
  mealPlanAvailability(input.profile.flags, true) === 'ok';
const offered = mealPlanOffered;

// ── Hard rules ────────────────────────────────────────────────────────────────────────────────────

export interface EligibleDish {
  dish: Dish;
  /** The variants the plan may use, in the order of `DISH_VARIANTS`. */
  variants: Dish['variants'];
}

/** The rules of the diet, allergies and dislikes, shared with the coach's food search (spec 033). */
export interface DietaryRules {
  tags: readonly EuAllergen[];
  byName: readonly string[];
  dislikes: readonly string[];
  /** The profile's diet, or pescatarian when it dislikes meat as a whole (D50). */
  diet: DietType;
}

/**
 * The rules of the profile's preferences: the allergies (by tag and by name) and the dislikes, where a
 * dislike that names a whole group (`dislikedGroup`: "pescado", "carne", "legumbres") leaves out
 * the group (D50), and so does an allergy to one ("alergia a las legumbres").
 */
export function dietaryRules(
  prefs: Pick<DietaryPrefs, 'dietType' | 'allergies' | 'dislikes'>,
): DietaryRules {
  const { tags, byName } = allergyTags(prefs.allergies);
  const groups = [
    ...prefs.allergies.flatMap(allergyGroups),
    ...prefs.dislikes.flatMap((dislike) => dislikedGroup(dislike) ?? []),
  ];
  const all = new Set<EuAllergen>([...tags, ...groups.flatMap((g) => g.tags)]);
  const noMeat =
    groups.some((g) => g.diet === 'pescatarian') &&
    (prefs.dietType === 'omnivore' || prefs.dietType === 'other');
  return {
    tags: EU_ALLERGENS.filter((tag) => all.has(tag)),
    byName,
    dislikes: [...prefs.dislikes, ...groups.flatMap((g) => g.names)],
    diet: noMeat ? 'pescatarian' : prefs.dietType,
  };
}

/** Whether names break an allergy checked by name or a dislike. */
export function namesBreakRules(names: readonly string[], rules: DietaryRules): boolean {
  return names.some(
    (name) =>
      rules.byName.some((term) => mentionsAllergy(name, term)) ||
      rules.dislikes.some((term) => mentionsDislike(name, term)),
  );
}

/**
 * The dishes the plan may use (Assumptions, AC6): of the user's diet, without a mapped allergen, without
 * an unknown allergy or a dislike in their names, within the time per meal; each with the variants the
 * profile allows.
 */
export function eligibleDishes(
  input: Pick<MealPlanInput, 'dishes' | 'prefs' | 'request' | 'profile'>,
): EligibleDish[] {
  const rules = dietaryRules(input.prefs);
  const dietType = rules.diet;
  const { maxPrepMinutes } = input.request;
  const excluded = excludedVariants(input.profile.flags);
  const out: EligibleDish[] = [];
  for (const dish of input.dishes) {
    if (dietType !== 'omnivore' && dietType !== 'other' && !dish.diets.includes(dietType)) continue;
    if (dish.allergens.some((tag) => rules.tags.includes(tag))) continue;
    if (maxPrepMinutes !== null && dish.prepMinutes > maxPrepMinutes) continue;
    const names = [
      ...dish.names,
      dish.name,
      ...dish.variants.flatMap((v) => v.ingredients.map((i) => i.label)),
    ];
    if (namesBreakRules(names, rules)) continue;
    const variants = DISH_VARIANTS.flatMap((variant) => {
      const info = dish.variants.find((v) => v.variant === variant);
      return info && !excluded.includes(variant) && info.food.servings.length > 0 ? [info] : [];
    });
    if (variants.length > 0) out.push({ dish, variants });
  }
  return out;
}

/**
 * The own recipes the plan may use (D3, D4): checked by the names of the recipe and its ingredients,
 * with the dictionary, against the allergies, the diet and the dislikes; never one with alcohol, for
 * anyone (D34).
 */
export function eligibleOwnRecipes(input: MealPlanInput): OwnRecipe[] {
  if (!input.request.useOwnRecipes) return [];
  const rules = dietaryRules(input.prefs);
  return input.ownRecipes.filter((recipe) => {
    if (recipe.food.servings.length === 0) return false;
    if (recipe.containsAlcohol === true || recipe.food.containsAlcohol === true) return false;
    const names = [recipe.food.name, ...recipe.ingredientNames];
    if (names.some(namesAlcohol)) return false;
    if (names.some((name) => nameAllergens(name).some((tag) => rules.tags.includes(tag)))) {
      return false;
    }
    return namesFitDiet(names, rules.diet) && !namesBreakRules(names, rules);
  });
}

// ── Candidates, scores and portions ───────────────────────────────────────────────────────────────

type Macros = Pick<Nutrients, 'kcal' | 'proteinG' | 'carbsG' | 'fatG'>;

const ZERO: Macros = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

const add = (a: Macros, b: Macros, times = 1): Macros => ({
  kcal: a.kcal + b.kcal * times,
  proteinG: a.proteinG + b.proteinG * times,
  carbsG: a.carbsG + b.carbsG * times,
  fatG: a.fatG + b.fatG * times,
});

interface Candidate {
  /** Variety key: the dish, or the own recipe's food. */
  key: string;
  dishId: string | null;
  variant: DishVariant | null;
  food: Food;
  /** One serving: "1 ración". */
  servingId: string;
  servingGrams: number;
  perServing: Macros;
  /** The food that brings most protein, for the lunch-and-dinner rule; null for an own recipe. */
  mainProtein: string | null;
  preferred: boolean;
}

const STEP = MEAL_PLAN_LIMITS.servingsStep;
const SERVING_OPTIONS: readonly number[] = Array.from(
  { length: Math.round((MEAL_PLAN_LIMITS.servingsMax - MEAL_PLAN_LIMITS.servingsMin) / STEP) + 1 },
  (_, i) => MEAL_PLAN_LIMITS.servingsMin + i * STEP,
);

const clampServings = (value: number) =>
  Math.min(
    MEAL_PLAN_LIMITS.servingsMax,
    Math.max(MEAL_PLAN_LIMITS.servingsMin, Math.round(value / STEP) * STEP),
  );

/** A variant's or recipe's first serving as a candidate. */
function candidateOf(
  food: Food,
  key: string,
  dishId: string | null,
  variant: DishVariant | null,
  mainProtein: string | null,
  preferred: boolean,
): Candidate | null {
  const serving = food.servings[0];
  if (!serving) return null;
  const n = itemNutrition(food.per100g, serving.grams);
  return {
    key,
    dishId,
    variant,
    food,
    servingId: serving.id,
    servingGrams: serving.grams,
    perServing: { kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG },
    mainProtein,
    preferred,
  };
}

function mainProteinOf(variant: Dish['variants'][number]): string | null {
  let best: { foodId: string; protein: number } | null = null;
  for (const ingredient of variant.ingredients) {
    if (ingredient.foodId === null) continue;
    if (!best || ingredient.nutrients.proteinG > best.protein) {
      best = { foodId: ingredient.foodId, protein: ingredient.nutrients.proteinG };
    }
  }
  return best?.foodId ?? null;
}

type Nutrient = MealPlanMiss['nutrient'];
const NUTRIENTS: readonly Nutrient[] = ['kcal', 'protein', 'carbs', 'fat'];
const FIELD: Record<Nutrient, keyof Macros> = {
  kcal: 'kcal',
  protein: 'proteinG',
  carbs: 'carbsG',
  fat: 'fatG',
};

interface Band {
  lo: number;
  hi: number;
  /** The value the score aims at inside the band. */
  aim: number;
  /** The target the deviations are relative to. */
  target: number;
}

/**
 * The tolerance of each nutrient (Assumptions, AC16): kcal ±5 % and never under `max(target × 0.95,
 * floor)`; protein 90–130 %; carbohydrates ±20 %; fat ±20 % and never under the fat minimum.
 */
function bandsOf(targets: MacroTotals, profile: MealPlanProfile): Record<Nutrient, Band> {
  const L = MEAL_PLAN_LIMITS;
  const noDeficit = blocksDecrease(profile.flags);
  const medical = profile.flags.includes('medical_condition');
  const band = (target: number, lo: number, hi: number, aim = target): Band => {
    const high = Math.max(hi, lo);
    return { lo, hi: high, aim: Math.min(Math.max(aim, lo), high), target: Math.max(target, 1) };
  };
  return {
    // A profile that gets no deficit (a minor, a low BMI) never lands under its target (D6).
    kcal: band(
      targets.kcal,
      Math.max(targets.kcal * (noDeficit ? 1 : 1 - L.kcalTolerance), profile.floorKcal),
      targets.kcal * (1 + L.kcalTolerance),
    ),
    // With a medical condition, protein aims at its target and stays near it (D13, KDIGO).
    protein: band(
      targets.proteinG,
      targets.proteinG * L.proteinMinShare,
      targets.proteinG * (medical ? L.proteinMaxShareMedical : L.proteinMaxShare),
      targets.proteinG * (medical ? 1 : 1.1),
    ),
    carbs: band(
      targets.carbsG,
      targets.carbsG * (1 - L.carbsTolerance),
      targets.carbsG * (1 + L.carbsTolerance),
    ),
    fat: band(
      targets.fatG,
      Math.max(targets.fatG * (1 - L.fatTolerance), profile.fatMinG),
      targets.fatG * (1 + L.fatTolerance),
    ),
  };
}

/** Outside the band (a miss) weighs far more than any distance inside it. */
const OUT_WEIGHT: Record<Nutrient, number> = { kcal: 4, protein: 2, carbs: 1, fat: 2 };
const IN_WEIGHT: Record<Nutrient, number> = { kcal: 2, protein: 0.5, carbs: 0.3, fat: 0.3 };
const MISS_WEIGHT = 1000;
/** A variant other than the preferred one fits only when it helps the day. */
const NOT_PREFERRED = 0.03;

/** `miss`: how far the day is outside its tolerances (0 within); `score`: what the search lowers. */
interface Evaluation {
  score: number;
  miss: number;
}

function evaluate(totals: Macros, bands: Record<Nutrient, Band>, penalty = 0): Evaluation {
  let miss = 0;
  let near = 0;
  for (const nutrient of NUTRIENTS) {
    const value = totals[FIELD[nutrient]];
    const b = bands[nutrient];
    const out = value < b.lo ? b.lo - value : value > b.hi ? value - b.hi : 0;
    miss += (OUT_WEIGHT[nutrient] * out) / b.target;
    near += (IN_WEIGHT[nutrient] * Math.abs(value - b.aim)) / b.target;
  }
  return { score: MISS_WEIGHT * miss + near + penalty, miss };
}

/** Within every tolerance, but for float noise. */
const within = (e: Evaluation) => e.miss < 1e-9;

function missesOf(totals: Macros, bands: Record<Nutrient, Band>): MealPlanMiss[] {
  const misses: MealPlanMiss[] = [];
  for (const nutrient of NUTRIENTS) {
    const value = totals[FIELD[nutrient]];
    const { lo, hi } = bands[nutrient];
    // Rounded first, so a miss of 0.4 g is no miss.
    const by = Math.round(value < lo ? value - lo : value > hi ? value - hi : 0);
    if (by !== 0) misses.push({ nutrient, by });
  }
  return misses;
}

interface DayContext {
  bands: Record<Nutrient, Band>;
  kept: Macros;
}

function dayEvaluation(
  picks: readonly Pick<Candidate, 'perServing' | 'preferred'>[],
  servings: readonly number[],
  ctx: DayContext,
): Evaluation {
  let totals = ctx.kept;
  let penalty = 0;
  picks.forEach((pick, i) => {
    totals = add(totals, pick.perServing, servings[i] ?? 1);
    if (!pick.preferred) penalty += NOT_PREFERRED;
  });
  return evaluate(totals, ctx.bands, penalty);
}

interface Scaled {
  servings: number[];
  evaluation: Evaluation;
}

/** Servings by steps of one quarter from a start, while the day improves: fast, for the search. */
function quickScale(
  picks: readonly Candidate[],
  start: readonly number[],
  ctx: DayContext,
): Scaled {
  const servings = [...start];
  let evaluation = dayEvaluation(picks, servings, ctx);
  for (let round = 0; round < 40; round++) {
    let best: { i: number; value: number; evaluation: Evaluation } | null = null;
    for (let i = 0; i < picks.length; i++) {
      for (const delta of [-STEP, STEP]) {
        const value = (servings[i] ?? 1) + delta;
        if (value < MEAL_PLAN_LIMITS.servingsMin || value > MEAL_PLAN_LIMITS.servingsMax) continue;
        const trial = [...servings];
        trial[i] = value;
        const e = dayEvaluation(picks, trial, ctx);
        if (e.score < (best?.evaluation.score ?? evaluation.score) - 1e-9) {
          best = { i, value, evaluation: e };
        }
      }
    }
    if (!best) break;
    servings[best.i] = best.value;
    evaluation = best.evaluation;
  }
  return { servings, evaluation };
}

/**
 * The portions of a day's dishes (`scalePortions`): every combination of 0.5–2 servings by quarters
 * (7 per meal, at most 7⁵), the best for the tolerances. Ties keep the first, so it is deterministic.
 */
export function scalePortions(
  picks: readonly Pick<Candidate, 'perServing' | 'preferred'>[],
  ctx: DayContext,
): Scaled {
  const n = picks.length;
  if (n === 0) return { servings: [], evaluation: evaluate(ctx.kept, ctx.bands) };
  const index = new Array<number>(n).fill(0);
  let best: Scaled = { servings: [], evaluation: { score: Infinity, miss: Infinity } };
  const total = SERVING_OPTIONS.length ** n;
  for (let k = 0; k < total; k++) {
    const servings = index.map((i) => SERVING_OPTIONS[i] ?? 1);
    const evaluation = dayEvaluation(picks, servings, ctx);
    if (evaluation.score < best.evaluation.score - 1e-9) best = { servings, evaluation };
    for (let d = n - 1; d >= 0; d--) {
      index[d] = (index[d] ?? 0) + 1;
      if ((index[d] ?? 0) < SERVING_OPTIONS.length) break;
      index[d] = 0;
    }
  }
  return best;
}

// ── Randomness (seeded) ───────────────────────────────────────────────────────────────────────────

/** mulberry32: a small seeded generator, so a seed always gives the same plan. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The seed of one day: the plan's seed mixed with the date. */
function daySeed(seed: number, date: string): number {
  let h = seed >>> 0;
  for (const char of date) h = Math.imul(h ^ char.charCodeAt(0), 2654435761) >>> 0;
  return h;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

// ── The plan ──────────────────────────────────────────────────────────────────────────────────────

/** Breakfasts and snacks may repeat more (Assumptions: variety). */
const REPEATABLE: readonly MealType[] = ['breakfast', 'mid_morning', 'afternoon_snack'];

interface Use {
  key: string;
  date: string;
  mealType: MealType;
  mainProtein: string | null;
}

/** Everything the plan computes once from the input. */
interface PlanContext {
  input: MealPlanInput;
  meals: readonly MealType[];
  /** Candidates by meal, grouped by variety key in the catalog's order. */
  byMeal: Map<MealType, Candidate[][]>;
  ownRecipes: Candidate[];
  bands: Record<Nutrient, Band>;
  notes: MealPlanNote[];
}

function contextOf(input: MealPlanInput): PlanContext {
  const preferred = preferredVariant(input.profile);
  const dishes = eligibleDishes(input);
  const meals = MEAL_PLAN_MEALS[input.request.mealsPerDay];
  const byMeal = new Map<MealType, Candidate[][]>();
  for (const meal of meals) {
    const groups: Candidate[][] = [];
    for (const { dish, variants } of dishes) {
      if (!dish.mealTypes.includes(meal)) continue;
      const hasPreferred = variants.some((v) => v.variant === preferred);
      const group = variants
        .map((info) =>
          candidateOf(
            info.food,
            dish.id,
            dish.id,
            info.variant,
            mainProteinOf(info),
            hasPreferred ? info.variant === preferred : info.variant === 'balanced',
          ),
        )
        .filter((c): c is Candidate => c !== null)
        .sort((a, b) => Number(b.preferred) - Number(a.preferred));
      if (group.length > 0) groups.push(group);
    }
    byMeal.set(meal, groups);
  }
  const ownRecipes = eligibleOwnRecipes(input)
    .map((recipe) => candidateOf(recipe.food, recipe.food.id, null, null, null, true))
    .filter((c): c is Candidate => c !== null);

  const notes: MealPlanNote[] = [];
  const { byName } = allergyTags(input.prefs.allergies);
  for (const term of byName) notes.push({ kind: 'allergy_by_name', term });
  const { dietType } = input.prefs;
  const diet = dietType !== 'omnivore' && dietType !== 'other';
  if (input.request.useOwnRecipes && (input.prefs.allergies.length > 0 || diet)) {
    notes.push({ kind: 'own_recipes_by_name' });
  }
  if (input.prefs.restrictions.length > 0) {
    notes.push({ kind: 'restrictions_unchecked', terms: [...input.prefs.restrictions] });
  }
  if (dietType === 'other') notes.push({ kind: 'diet_unchecked' });
  if (input.profile.flags.includes('medical_condition')) notes.push({ kind: 'medical_condition' });

  return {
    input,
    meals,
    byMeal,
    ownRecipes,
    bands: bandsOf(input.targets, input.profile),
    notes,
  };
}

function keptOf(input: MealPlanInput, date: string): { kept: Macros; mealTypes: MealType[] } {
  const items = input.existing.filter((item) => item.localDate === date);
  return {
    kept: items.reduce<Macros>((sum, item) => add(sum, item.nutrients), ZERO),
    mealTypes: MEAL_TYPES.filter((meal) => items.some((item) => item.mealType === meal)),
  };
}

/** The kcal each open meal aims at: what is left of the day, split by the meals' shares. */
function budgetsOf(
  input: MealPlanInput,
  open: readonly MealType[],
  kept: Macros,
): Map<MealType, number> {
  const split = MEAL_PLAN_LIMITS.kcalSplit[input.request.mealsPerDay] as Partial<
    Record<MealType, number>
  >;
  const sum = open.reduce((s, meal) => s + (split[meal] ?? 0), 0);
  const left = Math.max(0, input.targets.kcal - kept.kcal);
  return new Map(open.map((meal) => [meal, sum > 0 ? (left * (split[meal] ?? 0)) / sum : 0]));
}

const fitsBudget = (candidate: Candidate, budget: number) =>
  candidate.perServing.kcal > 0 &&
  budget / candidate.perServing.kcal >= MEAL_PLAN_LIMITS.servingsMin &&
  budget / candidate.perServing.kcal <= MEAL_PLAN_LIMITS.servingsMax;

/** The candidate groups of a meal on a day, in the day's seeded order (own recipes that fit, D3). */
function groupsFor(
  ctx: PlanContext,
  meal: MealType,
  budget: number,
  random: () => number,
): Candidate[][] {
  const own = ctx.ownRecipes.filter((c) => fitsBudget(c, budget)).map((c) => [c]);
  return shuffled([...(ctx.byMeal.get(meal) ?? []), ...own], random);
}

/** Whether a candidate keeps the variety rules (Assumptions) with the plan's other uses. */
function keepsVariety(
  candidate: Candidate,
  meal: MealType,
  date: string,
  uses: readonly Use[],
): boolean {
  return varietyCost(candidate, meal, date, uses) === 0;
}

/**
 * How badly a candidate breaks the variety rules, 0 when it keeps them: a dish once too often costs 1,
 * on the same day or the day before or after 2, the main protein of the day's other main meal 3. When no dish keeps
 * them, the plan takes the cheapest break (D7).
 */
function varietyCost(
  candidate: Candidate,
  meal: MealType,
  date: string,
  uses: readonly Use[],
): number {
  const same = uses.filter((u) => u.key === candidate.key);
  const max = REPEATABLE.includes(meal)
    ? MEAL_PLAN_LIMITS.repeatableMaxPerPlan
    : MEAL_PLAN_LIMITS.dishMaxPerPlan;
  let cost = Math.max(0, same.length + 1 - max);
  // The same day counts too: a dish is never twice in one day.
  const near = new Set([addDays(date, -1), date, addDays(date, 1)]);
  cost += 2 * same.filter((u) => near.has(u.date)).length;
  if (candidate.mainProtein !== null && (meal === 'lunch' || meal === 'dinner')) {
    const other = meal === 'lunch' ? 'dinner' : 'lunch';
    const clash = uses.some(
      (u) => u.date === date && u.mealType === other && u.mainProtein === candidate.mainProtein,
    );
    if (clash) cost += 3;
  }
  return cost;
}

/** The candidate that breaks the variety rules least, never a dish already on the day if avoidable. */
function cheapestBreak(
  list: readonly Candidate[],
  meal: MealType,
  date: string,
  uses: readonly Use[],
  budget: number,
  onDay: (c: Candidate) => boolean,
): Candidate | undefined {
  let best: { c: Candidate; cost: number } | null = null;
  for (const c of list) {
    const cost =
      (onDay(c) ? 100 : 0) + varietyCost(c, meal, date, uses) + (fitsBudget(c, budget) ? 0 : 0.5);
    if (!best || cost < best.cost) best = { c, cost };
  }
  return best?.c;
}

const useOf = (candidate: Candidate, meal: MealType, date: string): Use => ({
  key: candidate.key,
  date,
  mealType: meal,
  mainProtein: candidate.mainProtein,
});

/** The picks of one day, before the final portions. */
interface DayPicks {
  meals: MealType[];
  picks: Candidate[];
  ctx: DayContext;
  noDish: MealType[];
  /** Meals whose pick broke a variety rule, for want of a dish that kept them (D7). */
  relaxed: number;
  /** The search's portions, before the exhaustive ones. */
  quick: Scaled;
}

/**
 * The dishes of one day (AC5, AC6): a first pick per meal in the seeded order that keeps the variety
 * rules and fits the meal's share; then, while the day misses its tolerance, the first change of one
 * meal (another dish or another variant) that brings it within, else the best change. The variety
 * rules give way only when no dish of the meal could keep them (D7).
 */
function pickDay(ctx: PlanContext, date: string, seed: number, others: readonly Use[]): DayPicks {
  const random = generator(daySeed(seed, date));
  const { kept, mealTypes: keptMeals } = keptOf(ctx.input, date);
  const open = ctx.meals.filter((meal) => !keptMeals.includes(meal));
  const budgets = budgetsOf(ctx.input, open, kept);
  const dayCtx: DayContext = { bands: ctx.bands, kept };
  const split = MEAL_PLAN_LIMITS.kcalSplit[ctx.input.request.mealsPerDay] as Partial<
    Record<MealType, number>
  >;
  // The big meals pick first, so they get the widest choice.
  const order = [...open].sort((a, b) => (split[b] ?? 0) - (split[a] ?? 0));
  const groups = new Map(
    order.map((meal) => [meal, groupsFor(ctx, meal, budgets.get(meal) ?? 0, random)]),
  );

  const chosen = new Map<MealType, Candidate>();
  const noDish: MealType[] = [];
  let relaxed = 0;
  const usesWith = (except: MealType | null): Use[] => [
    ...others,
    ...[...chosen.entries()]
      .filter(([meal]) => meal !== except)
      .map(([meal, c]) => useOf(c, meal, date)),
  ];
  const sameDay = (c: Candidate, except: MealType | null) =>
    [...chosen.entries()].some(([meal, other]) => meal !== except && other.key === c.key);

  for (const meal of order) {
    const list = groups.get(meal) ?? [];
    if (list.length === 0) {
      noDish.push(meal);
      continue;
    }
    const uses = usesWith(meal);
    const flat = list.flat();
    const budget = budgets.get(meal) ?? 0;
    const varied =
      flat.find((c) => keepsVariety(c, meal, date, uses) && fitsBudget(c, budget) && c.preferred) ??
      flat.find((c) => keepsVariety(c, meal, date, uses) && fitsBudget(c, budget)) ??
      flat.find((c) => keepsVariety(c, meal, date, uses));
    const pick = varied ?? cheapestBreak(flat, meal, date, uses, budget, (c) => sameDay(c, meal));
    if (!varied) relaxed++;
    if (pick) chosen.set(meal, pick);
  }

  const meals = open.filter((meal) => chosen.has(meal));
  const startOf = (picks: readonly Candidate[]) =>
    picks.map((c, i) =>
      clampServings((budgets.get(meals[i] as MealType) ?? 0) / Math.max(c.perServing.kcal, 1)),
    );
  let picks = meals.map((meal) => chosen.get(meal) as Candidate);
  let current = quickScale(picks, startOf(picks), dayCtx);

  for (let pass = 0; pass < 4 && !within(current.evaluation); pass++) {
    let improved = false;
    for (let i = 0; i < meals.length && !within(current.evaluation); i++) {
      const meal = meals[i] as MealType;
      const uses = usesWith(meal);
      let best: { pick: Candidate; scaled: typeof current } | null = null;
      for (const candidate of (groups.get(meal) ?? []).flat()) {
        if (candidate === picks[i]) continue;
        if (!keepsVariety(candidate, meal, date, uses) || sameDay(candidate, meal)) continue;
        const trial = picks.map((p, j) => (j === i ? candidate : p));
        const start = current.servings.map((s, j) => (j === i ? (startOf(trial)[i] ?? 1) : s));
        const scaled = quickScale(trial, start, dayCtx);
        if (
          scaled.evaluation.score <
          (best?.scaled.evaluation.score ?? current.evaluation.score) - 1e-9
        ) {
          best = { pick: candidate, scaled };
          if (within(scaled.evaluation)) break;
        }
      }
      if (best) {
        picks = picks.map((p, j) => (j === i ? best.pick : p));
        chosen.set(meal, best.pick);
        current = best.scaled;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return { meals, picks, ctx: dayCtx, noDish, relaxed, quick: current };
}

/** The day's slots with their final portions and snapshots, its totals and misses. */
function dayOf(
  ctx: PlanContext,
  date: string,
  day: DayPicks,
  keptMeals: MealType[],
  exact = true,
): MealPlanDay {
  // The attempts compare with the search's portions; only the plan kept gets the exhaustive ones.
  const { servings } = exact ? scalePortions(day.picks, day.ctx) : day.quick;
  const slots = day.picks.map((pick, i) =>
    slotOf(pick, day.meals[i] as MealType, servings[i] ?? 1),
  );
  return finishDay(ctx, date, slots, day.ctx.kept, keptMeals);
}

function slotOf(pick: Candidate, mealType: MealType, servings: number): MealPlanSlot {
  // The planned item's snapshot, computed as the food log does (spec 005 AC9).
  const grams = Math.round(pick.servingGrams * servings * 10) / 10;
  return {
    mealType,
    foodId: pick.food.id,
    dishId: pick.dishId,
    variant: pick.variant,
    label: pick.food.name,
    servings,
    portion: { kind: 'serving', servingId: pick.servingId, servings },
    nutrients: itemNutrition(pick.food.per100g, grams),
  };
}

const rounded = (m: Macros): MacroTotals => ({
  kcal: Math.round(m.kcal),
  proteinG: Math.round(m.proteinG),
  carbsG: Math.round(m.carbsG),
  fatG: Math.round(m.fatG),
});

function finishDay(
  ctx: PlanContext,
  date: string,
  slots: MealPlanSlot[],
  kept: Macros,
  keptMeals: MealType[],
): MealPlanDay {
  const order = (meal: MealType) => MEAL_TYPES.indexOf(meal);
  const sorted = [...slots].sort((a, b) => order(a.mealType) - order(b.mealType));
  const totals = sorted.reduce<Macros>((sum, slot) => add(sum, slot.nutrients), kept);
  return {
    localDate: date,
    slots: sorted,
    keptMealTypes: keptMeals,
    kept: rounded(kept),
    targets: rounded(ctx.input.targets),
    totals: rounded(totals),
    misses: missesOf(totals, ctx.bands),
  };
}

function usesOfDay(day: MealPlanDay, ctx: PlanContext): Use[] {
  return day.slots.map((slot) => ({
    key: slot.dishId ?? slot.foodId,
    date: day.localDate,
    mealType: slot.mealType,
    mainProtein: mainProteinOfSlot(ctx, slot),
  }));
}

function mainProteinOfSlot(ctx: PlanContext, slot: MealPlanSlot): string | null {
  if (slot.dishId === null) return null;
  const dish = ctx.input.dishes.find((d) => d.id === slot.dishId);
  const variant = dish?.variants.find((v) => v.food.id === slot.foodId);
  return variant ? mainProteinOf(variant) : null;
}

function noDishNotes(meals: readonly MealType[]): MealPlanNote[] {
  return MEAL_TYPES.filter((meal) => meals.includes(meal)).map((mealType) => ({
    kind: 'no_dish' as const,
    mealType,
  }));
}

/**
 * The plan of the chosen days (AC5, AC6, AC16): their empty meals filled, in date order; the same input
 * gives the same plan. Days that already have food keep it and count it.
 */
export function buildMealPlan(input: MealPlanInput): MealPlan {
  if (!offered(input)) return { days: [], notes: [] };
  const ctx = contextOf(input);
  let best: Attempt | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const result = planAttempt(ctx, attemptSeed(input.request.seed, attempt));
    if (!best || worse(best, result)) best = result;
    if (best.relaxed === 0 && best.missDays === 0) break;
  }
  const kept = best as Attempt;
  const days = kept.picks.map(({ date, day, keptMeals }) => dayOf(ctx, date, day, keptMeals));
  return { days, notes: [...ctx.notes, ...kept.plan.notes] };
}

/**
 * A greedy pick can lead a later day into a dead end (two dishes left that share their main protein).
 * The plan then tries again with seeds derived from the user's, and keeps the attempt that breaks the
 * fewest variety rules, then misses the fewest days (D7); still deterministic.
 */
const ATTEMPTS = 8;

interface Attempt {
  plan: MealPlan;
  picks: { date: string; day: DayPicks; keptMeals: MealType[] }[];
  relaxed: number;
  missDays: number;
}

const attemptSeed = (seed: number, attempt: number) =>
  attempt === 0 ? seed : daySeed(seed, `attempt-${attempt}`);

const worse = (a: Attempt, b: Attempt) =>
  b.relaxed < a.relaxed || (b.relaxed === a.relaxed && b.missDays < a.missDays);

function planAttempt(ctx: PlanContext, seed: number): Attempt {
  const days: MealPlanDay[] = [];
  const all: Attempt['picks'] = [];
  const uses: Use[] = [];
  const noDish = new Set<MealType>();
  let relaxed = 0;
  for (const date of [...ctx.input.request.days].sort()) {
    const picks = pickDay(ctx, date, seed, uses);
    relaxed += picks.relaxed;
    for (const meal of picks.noDish) noDish.add(meal);
    const keptMeals = keptOf(ctx.input, date).mealTypes;
    const day = dayOf(ctx, date, picks, keptMeals, false);
    days.push(day);
    all.push({ date, day: picks, keptMeals });
    uses.push(...usesOfDay(day, ctx));
  }
  return {
    plan: { days, notes: noDishNotes([...noDish]) },
    picks: all,
    relaxed,
    missDays: days.filter((d) => d.misses.length > 0).length,
  };
}

// ── The AI plan's picks (part c) ──────────────────────────────────────────────────────────────────

/** The open meals of each day of a plan (none kept), with the kcal each aims at: the day's split. */
export function mealPlanOpenMeals(
  input: MealPlanInput,
): { localDate: string; meals: { mealType: MealType; kcalAim: number }[] }[] {
  if (!offered(input)) return [];
  const meals = MEAL_PLAN_MEALS[input.request.mealsPerDay];
  return [...input.request.days].sort().map((localDate) => {
    const { kept, mealTypes } = keptOf(input, localDate);
    const open = meals.filter((meal) => !mealTypes.includes(meal));
    const budgets = budgetsOf(input, open, kept);
    return {
      localDate,
      meals: open.map((mealType) => ({
        mealType,
        kcalAim: Math.round(budgets.get(mealType) ?? 0),
      })),
    };
  });
}

/** A pick of the AI plan: the food of a dish variant, or of an own recipe, for a meal of a day. */
export interface MealPlanPick {
  localDate: string;
  mealType: MealType;
  foodId: string;
}

/** A pick the hard rules allow for a meal: a variant of a dish that suits it, or an own recipe that fits. */
function candidateForMeal(
  ctx: PlanContext,
  meal: MealType,
  foodId: string,
  budget: number,
): Candidate | null {
  const fromDish = (ctx.byMeal.get(meal) ?? []).flat().find((c) => c.food.id === foodId);
  if (fromDish) return fromDish;
  const own = ctx.ownRecipes.find((c) => c.food.id === foodId);
  return own && fitsBudget(own, budget) ? own : null;
}

/** What `planFromPicks` made of the model's picks. */
export interface MealPlanFromPicks {
  plan: MealPlan;
  /** Slots not taken from the model: a refused pick, a dish past its repeats (D35), a floor (D37). */
  replaced: number;
  /** Open meals the model gave no usable pick for (a broken rule, an unknown ref, none): D38. */
  refused: number;
  /** The days with a slot not taken from the model, in date order: their reason may not fit (D38). */
  changedDays: string[];
}

/**
 * How far a day breaks the rules no plan may break (AC16, D6, D13), 0 when it keeps them: under the
 * kcal floor `max(target × 0.95, floor)` (the target itself without a deficit), under the fat minimum,
 * or, with a medical condition, over 110 % of the protein target. Half a unit is rounding.
 */
function hardMiss(totals: Macros, ctx: PlanContext): number {
  const { kcal, fat, protein } = ctx.bands;
  const under = (value: number, band: Band) => Math.max(0, band.lo - value - 0.5) / band.target;
  let miss = under(totals.kcal, kcal) + under(totals.fatG, fat);
  if (ctx.input.profile.flags.includes('medical_condition')) {
    miss += Math.max(0, totals.proteinG - protein.hi - 0.5) / protein.target;
  }
  return miss;
}

const totalsOf = (picks: readonly Candidate[], servings: readonly number[], kept: Macros) =>
  picks.reduce<Macros>((sum, pick, i) => add(sum, pick.perServing, servings[i] ?? 1), kept);

/**
 * The free plan's pick for a slot (AC11), or, when that dish is already on the day or past its repeats,
 * the first dish of the meal that is neither (the preferred variant first).
 */
function fallbackFor(
  ctx: PlanContext,
  meal: MealType,
  freeDay: MealPlanDay | undefined,
  onDay: readonly Candidate[],
  budget: number,
  capped: (c: Candidate) => boolean,
): Candidate | null {
  const free = freeDay?.slots.find((slot) => slot.mealType === meal);
  const pick = free ? candidateFromSlot(ctx, free) : null;
  const clash = (c: Candidate) => onDay.some((other) => other.key === c.key);
  if (pick && !clash(pick) && !capped(pick)) return pick;
  const pool = (ctx.byMeal.get(meal) ?? []).flat().filter((c) => !clash(c));
  const open = pool.filter((c) => !capped(c));
  return (
    open.find((c) => c.preferred && fitsBudget(c, budget)) ??
    open.find((c) => fitsBudget(c, budget)) ??
    open[0] ??
    pool[0] ??
    null
  );
}

/**
 * The AI plan from its picks (part c, AC11, AC16). A pick stays when the hard rules allow it: a variant
 * the profile may have, of a dish of the user's diet, without their allergens or dislikes, within the
 * time, that suits the meal (an own recipe whose 0.5–2 servings fit the meal's share), not a dish
 * already on that day, and within the free plan's repeats per plan (D35). Any other pick, and any open
 * meal without one, takes the free plan's pick for that slot. The portions are then scaled within the
 * tolerances of the free plan; a day still out of them may switch a dish to another of its variants.
 * A day under its kcal floor or fat minimum, or over the protein cap of a medical condition, changes
 * one dish at a time for the one that helps most; if it still breaks them and the free plan's day
 * does not, it is the free plan's day (D37).
 */
export function planFromPicks(
  input: MealPlanInput,
  picks: readonly MealPlanPick[],
): MealPlanFromPicks {
  if (!offered(input))
    return { plan: { days: [], notes: [] }, replaced: 0, refused: 0, changedDays: [] };
  const ctx = contextOf(input);
  const free = buildMealPlan(input);
  let replaced = 0;
  let refused = 0;
  const changedDays: string[] = [];
  const days: MealPlanDay[] = [];
  const uses = new Map<string, number>();
  const capOf = (meal: MealType) =>
    REPEATABLE.includes(meal)
      ? MEAL_PLAN_LIMITS.repeatableMaxPerPlan
      : MEAL_PLAN_LIMITS.dishMaxPerPlan;
  const capped = (meal: MealType) => (c: Candidate) => (uses.get(c.key) ?? 0) + 1 > capOf(meal);

  for (const date of [...input.request.days].sort()) {
    const { kept, mealTypes: keptMeals } = keptOf(input, date);
    const open = ctx.meals.filter((meal) => !keptMeals.includes(meal));
    const budgets = budgetsOf(input, open, kept);
    const freeDay = free.days.find((day) => day.localDate === date);
    const changed = new Set<MealType>();
    const meals: MealType[] = [];
    let chosen: Candidate[] = [];
    for (const meal of open) {
      const budget = budgets.get(meal) ?? 0;
      const wanted = picks.find((p) => p.localDate === date && p.mealType === meal);
      let pick = wanted ? candidateForMeal(ctx, meal, wanted.foodId, budget) : null;
      let refusedPick = pick === null || chosen.some((c) => c.key === pick?.key);
      if (refusedPick) pick = null;
      if (pick && capped(meal)(pick)) pick = null;
      if (!pick) {
        pick = fallbackFor(ctx, meal, freeDay, chosen, budget, capped(meal));
        if (!pick) refusedPick = false;
        else changed.add(meal);
      }
      if (refusedPick) refused++;
      if (pick) {
        meals.push(meal);
        chosen.push(pick);
      }
    }

    const dayCtx: DayContext = { bands: ctx.bands, kept };
    let current = scalePortions(chosen, dayCtx);
    for (let pass = 0; pass < 3 && !within(current.evaluation); pass++) {
      let best: { i: number; pick: Candidate; scaled: Scaled } | null = null;
      for (let i = 0; i < chosen.length; i++) {
        const now = chosen[i] as Candidate;
        if (now.dishId === null) continue;
        const group =
          (ctx.byMeal.get(meals[i] as MealType) ?? []).find((g) => g[0]?.key === now.key) ?? [];
        for (const other of group) {
          if (other.food.id === now.food.id) continue;
          const trial = chosen.map((c, j) => (j === i ? other : c));
          const scaled = quickScale(trial, current.servings, dayCtx);
          const bar = best?.scaled.evaluation.miss ?? current.evaluation.miss;
          if (scaled.evaluation.miss < bar - 1e-9) best = { i, pick: other, scaled };
        }
      }
      if (!best) break;
      const { i, pick } = best;
      chosen = chosen.map((c, j) => (j === i ? pick : c));
      current = scalePortions(chosen, dayCtx);
    }

    // The floors (AC16): one dish at a time, the change that brings the day closest to them.
    let miss = hardMiss(totalsOf(chosen, current.servings, kept), ctx);
    for (let pass = 0; pass < chosen.length && miss > 0; pass++) {
      let best: { i: number; pick: Candidate; miss: number; score: number } | null = null;
      for (let i = 0; i < chosen.length; i++) {
        const meal = meals[i] as MealType;
        const budget = budgets.get(meal) ?? 0;
        const pool = [
          ...(ctx.byMeal.get(meal) ?? []).flat(),
          ...ctx.ownRecipes.filter((c) => fitsBudget(c, budget)),
        ];
        for (const candidate of pool) {
          if (chosen.some((c, j) => j !== i && c.key === candidate.key)) continue;
          if (candidate.food.id === chosen[i]?.food.id || capped(meal)(candidate)) continue;
          const trial = chosen.map((c, j) => (j === i ? candidate : c));
          const start = current.servings.map((s, j) =>
            j === i ? clampServings(budget / Math.max(candidate.perServing.kcal, 1)) : s,
          );
          const scaled = quickScale(trial, start, dayCtx);
          const trialMiss = hardMiss(totalsOf(trial, scaled.servings, kept), ctx);
          if (trialMiss >= miss - 1e-9) continue;
          const better =
            !best ||
            trialMiss < best.miss - 1e-9 ||
            (trialMiss < best.miss + 1e-9 && scaled.evaluation.score < best.score);
          if (better)
            best = { i, pick: candidate, miss: trialMiss, score: scaled.evaluation.score };
        }
      }
      if (!best) break;
      const { i, pick } = best;
      chosen = chosen.map((c, j) => (j === i ? pick : c));
      changed.add(meals[i] as MealType);
      current = scalePortions(chosen, dayCtx);
      miss = hardMiss(totalsOf(chosen, current.servings, kept), ctx);
    }

    let day = finishDay(
      ctx,
      date,
      chosen.map((pick, i) => slotOf(pick, meals[i] as MealType, current.servings[i] ?? 1)),
      kept,
      keptMeals,
    );
    if (miss > 0 && freeDay && hardMiss(freeDay.totals, ctx) < miss - 1e-9) {
      for (const slot of freeDay.slots) {
        const index = meals.indexOf(slot.mealType);
        if (index < 0 || chosen[index]?.food.id !== slot.foodId) changed.add(slot.mealType);
      }
      day = freeDay;
    }
    for (const slot of day.slots) {
      const key = slot.dishId ?? slot.foodId;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
    replaced += changed.size;
    if (changed.size > 0) changedDays.push(date);
    days.push(day);
  }
  return { plan: { days, notes: free.notes }, replaced, refused, changedDays };
}

/** "Otra propuesta" (AC7): the day again with another seed, the other days as they are. */
export function replanDay(
  plan: MealPlan,
  input: MealPlanInput,
  date: string,
  seed: number,
): MealPlan {
  if (!offered(input)) return plan;
  const ctx = contextOf(input);
  const others = plan.days.filter((d) => d.localDate !== date).flatMap((d) => usesOfDay(d, ctx));
  const kept = keptOf(input, date).mealTypes;
  let best: { day: MealPlanDay; relaxed: number; picks: DayPicks } | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const picks = pickDay(ctx, date, attemptSeed(seed, attempt), others);
    const day = dayOf(ctx, date, picks, kept, false);
    const better =
      !best ||
      picks.relaxed < best.relaxed ||
      (picks.relaxed === best.relaxed && day.misses.length < best.day.misses.length);
    if (better) best = { day, relaxed: picks.relaxed, picks };
    if (best && best.relaxed === 0 && best.day.misses.length === 0) break;
  }
  const day = dayOf(ctx, date, (best as { picks: DayPicks }).picks, kept);
  return { ...plan, days: plan.days.map((d) => (d.localDate === date ? day : d)) };
}

export interface MealPlanAlternative {
  slot: MealPlanSlot;
  /** The day with this alternative, every portion scaled again. */
  day: MealPlanDay;
}

/**
 * "Cambiar" (AC7): up to three other dishes for a meal, each with the day scaled again; those that keep
 * the day within tolerance first, best first (D8).
 */
export function alternativesFor(
  plan: MealPlan,
  input: MealPlanInput,
  date: string,
  mealType: MealType,
): MealPlanAlternative[] {
  if (!offered(input)) return [];
  const ctx = contextOf(input);
  const day = plan.days.find((d) => d.localDate === date);
  const current = day?.slots.find((s) => s.mealType === mealType);
  if (!day || !current) return [];
  const { kept, mealTypes: keptMeals } = keptOf(input, date);
  const dayCtx: DayContext = { bands: ctx.bands, kept };
  const rest = day.slots.filter((s) => s.mealType !== mealType);
  const restPicks = rest.map((slot) => candidateFromSlot(ctx, slot));
  if (restPicks.some((p) => p === null)) return [];
  const fixed = restPicks as Candidate[];
  const others = [
    ...plan.days.filter((d) => d.localDate !== date).flatMap((d) => usesOfDay(d, ctx)),
    ...rest.map((slot, i) => useOf(fixed[i] as Candidate, slot.mealType, date)),
  ];
  const budget =
    budgetsOf(input, [...rest.map((s) => s.mealType), mealType], kept).get(mealType) ?? 0;
  const pool = [
    ...(ctx.byMeal.get(mealType) ?? []).flat(),
    ...ctx.ownRecipes.filter((c) => fitsBudget(c, budget)),
  ];
  const currentKey = current.dishId ?? current.foodId;
  const scored = pool
    .filter((c) => c.key !== currentKey && !fixed.some((p) => p.key === c.key))
    .filter((c) => keepsVariety(c, mealType, date, others))
    .map((c) => {
      const picks = [...fixed, c];
      const start = [
        ...rest.map((s) => s.servings),
        clampServings(budget / Math.max(c.perServing.kcal, 1)),
      ];
      return { c, score: quickScale(picks, start, dayCtx).evaluation.score };
    })
    .sort((a, b) => a.score - b.score);

  // One alternative per dish: its best variant.
  const seen = new Set<string>();
  const out: MealPlanAlternative[] = [];
  for (const { c } of scored) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    const picks = [...fixed, c];
    const { servings } = scalePortions(picks, dayCtx);
    const slots = picks.map((p, i) =>
      slotOf(p, i < rest.length ? (rest[i] as MealPlanSlot).mealType : mealType, servings[i] ?? 1),
    );
    const next = finishDay(ctx, date, slots, kept, keptMeals);
    out.push({ slot: slots[slots.length - 1] as MealPlanSlot, day: next });
    if (out.length === MEAL_PLAN_LIMITS.alternatives) break;
  }
  return out.sort((a, b) => a.day.misses.length - b.day.misses.length);
}

function candidateFromSlot(ctx: PlanContext, slot: MealPlanSlot): Candidate | null {
  const food =
    ctx.input.dishes.flatMap((d) => d.variants).find((v) => v.food.id === slot.foodId)?.food ??
    ctx.input.ownRecipes.find((r) => r.food.id === slot.foodId)?.food;
  if (!food) return null;
  return candidateOf(
    food,
    slot.dishId ?? slot.foodId,
    slot.dishId,
    slot.variant,
    mainProteinOfSlot(ctx, slot),
    true,
  );
}

/** Puts an alternative in the plan ("Cambiar"). */
export function applyAlternative(plan: MealPlan, alternative: MealPlanAlternative): MealPlan {
  const date = alternative.day.localDate;
  return { ...plan, days: plan.days.map((d) => (d.localDate === date ? alternative.day : d)) };
}

/** "Quitar" (AC7): the meal leaves the plan; the other portions stay as they are (D9). */
export function removeSlot(
  plan: MealPlan,
  input: MealPlanInput,
  date: string,
  mealType: MealType,
): MealPlan {
  const ctx = contextOf(input);
  return {
    ...plan,
    days: plan.days.map((day) => {
      if (day.localDate !== date) return day;
      const { kept, mealTypes } = keptOf(input, date);
      const slots = day.slots.filter((s) => s.mealType !== mealType);
      return finishDay(ctx, date, slots, kept, mealTypes);
    }),
  };
}

/**
 * "Añadir al plan" (AC8): the plan's meals as planned items of spec 013, one bulk write, and the undo
 * that removes exactly them (stamp it at undo time). The hard rules are checked again with the input
 * of the tap: a meal the profile no longer allows (an allergy added since the preview), or whose food
 * is unknown, is skipped and counted.
 */
export function acceptMealPlan(
  plan: MealPlan,
  input: MealPlanInput,
  newId: () => string,
  recordedAt: string,
  /** An AI plan (part c): the container's origin is `ai` with its job (spec 028 AC14). */
  aiJobId: string | null = null,
): {
  changes: PlanChanges;
  undo: PlanChanges;
  items: PlannedMealItem[];
  skipped: number;
  container: PlanContainer;
} {
  const foods = new Map<string, Food>();
  if (offered(input)) {
    for (const { variants } of eligibleDishes(input)) {
      for (const v of variants) foods.set(v.food.id, v.food);
    }
    for (const recipe of eligibleOwnRecipes(input)) foods.set(recipe.food.id, recipe.food);
  }
  const items: PlannedMealItem[] = [];
  let skipped = 0;
  for (const day of plan.days) {
    for (const slot of day.slots) {
      const food = foods.get(slot.foodId);
      if (!food) {
        skipped++;
        continue;
      }
      const row = plannedMealItemFromUpsert(
        {
          kind: 'food',
          id: newId(),
          localDate: day.localDate,
          mealType: slot.mealType,
          foodId: slot.foodId,
          portion: slot.portion,
          recordedAt,
        },
        food,
      );
      if (!('error' in row)) items.push(row);
    }
  }
  // Spec 028 AC14: one container over the menu's days; the API sets the items' origin from it.
  const container = menuContainer(
    newId(),
    plan.days.map((day) => day.localDate),
    recordedAt,
    aiJobId,
  );
  const inMenu = items.map((item) => ({
    ...item,
    containerId: container.id,
    origin: container.origin,
  }));
  return {
    items: inMenu,
    skipped,
    container,
    changes: {
      mealItems: { upserts: inMenu, deletes: [], containers: [container] },
      workouts: { upserts: [], deletes: [] },
    },
    undo: {
      mealItems: {
        upserts: [],
        deletes: inMenu.map((item) => ({ id: item.id, recordedAt })),
        containerDeletes: [{ id: container.id, recordedAt }],
      },
      workouts: { upserts: [], deletes: [] },
    },
  };
}
