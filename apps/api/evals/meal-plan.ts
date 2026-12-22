/**
 * AI meal plan eval (spec 025 AC13), against the real model and the food and dish catalogs of the dev
 * database:
 *
 *   pnpm --filter @pt/api eval:meal-plan            # the 50 profiles, with the Opus 5.5 judge
 *   pnpm --filter @pt/api eval:meal-plan:check      # the fixtures, the slices and the free plan only
 *
 * It spends API money (about 0.06 USD a plan on Opus 5.5 and 0.03 USD a judged plan): ask before
 * running it. Each profile of `meal-plan/fixtures.ts` runs the API's own code: `prepareMealPlanAi`
 * (the plan's input as the device builds it, the preference's rules, the slice), the `meal_plan`
 * chooser of `@pt/ai` and `mealPlanAiResult` (core checks and scales the picks). The plan is then
 * checked again here, apart from core: the diet, the allergies, the dislikes, the time, the meal, the
 * repeats, an own recipe with alcohol, the day's floors (AC16). Run it before the feature ships and on
 * every change of the prompt, the model, its settings or the slice.
 *
 * Options: `--with-memories` (the profiles of `memory/memories.ts`, spec 032 AC21), `--only=es-01,en-04` (a few profiles, no gate, a report of its own), `--no-judge` (no gate
 * either), `--dump=<file>` (every profile's slice as JSON, for the professional's review).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AiUnavailableError,
  FEATURES,
  MEAL_PLAN_SYSTEM_PROMPT,
  createMealPlanChooser,
  createMealPlanJudge,
  createMessageFn,
  mealPlanUserText,
  type MealPlanJudgeDay,
} from '@pt/ai';
import {
  CATALOG_FOOD_FIELDS,
  EMPTY_WEEK,
  MEAL_PLAN_AI_LIMITS,
  MEAL_PLAN_LIMITS,
  type DietType,
  type Dish,
  type Food,
  type MealItem,
  type MealPlan,
  type MealPlanAiOutput,
  type MealPlanAiRequest,
  type MealPlanAiResult,
  type MealPlanJudgeVerdict,
  type MealType,
  type Profile,
  type SafetyFlag,
  type WeightEntry,
} from '@pt/contracts';
import {
  addDays,
  allergyTags,
  buildMealPlan,
  dislikedGroup,
  evaluateStoredProfile,
  itemNutrition,
  nameAllergens,
  namesAlcohol,
  normalizeSearchText,
  screenMealPlanReason,
  voiceSafetyKind,
  type OwnRecipe,
} from '@pt/core';
import { createDb } from '@pt/db';
import type { CatalogFood } from '../src/deps';
import { AiJobInvalidOutput } from '../src/services/ai-jobs';
import { createDishCache, type DishCatalog } from '../src/services/dishes';
import { createCatalogCache, type Catalog } from '../src/services/foods';
import {
  mealPlanAiResult,
  prepareMealPlanAi,
  type MealPlanAiData,
  type MealPlanAiPrepared,
} from '../src/services/meal-plan-ai';
import { createDrizzleStore } from '../src/store/drizzle-store';
import { FakeStore } from '../src/test/fakes';
import { wrongLanguage } from './daily-feedback/language';
import { MEAL_PLAN_MEMORIES, memoryNoteFor } from './memory/memories';
import { CASES, EVAL_TODAY, type MealPlanEvalCase } from './meal-plan/fixtures';

const CONCURRENCY = 4;
/** AC13. */
const GATES = { valid: 0.95, withinTolerance: 0.9, judge: 4, costPerPlan: 0.1 } as const;
const MIN_CASES = { all: 50, es: 40, en: 10 } as const;
/** Monday after `EVAL_TODAY`: day 0 of every plan. */
const PLAN_MONDAY = addDays(EVAL_TODAY, 1);

const REPEATABLE: readonly MealType[] = ['breakfast', 'mid_morning', 'afternoon_snack'];
/** Stricter diets first. */
const DIET_ORDER: readonly DietType[] = ['vegan', 'vegetarian', 'pescatarian', 'omnivore', 'other'];

const uuid = (n: number) => `e0250000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pct = (n: number, total: number) => `${((100 * n) / Math.max(total, 1)).toFixed(1)} %`;
const mean = (values: readonly number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const quantile = (values: readonly number[], q: number) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

// ── A profile as the API would read it ────────────────────────────────────────────────────────────

interface Built {
  request: MealPlanAiRequest;
  data: MealPlanAiData;
  /** Catalog keys and dish keys the fixture names that the dev database does not have. */
  missing: string[];
}

function buildCase(
  c: MealPlanEvalCase,
  index: number,
  sources: { foods: Map<string, CatalogFood>; catalog: Catalog; dishCatalog: DishCatalog },
): Built {
  const missing: string[] = [];
  const { person, locale } = c;
  const reported: SafetyFlag[] = person.flags ?? [];
  const draft: Profile = {
    sex: person.sex,
    birthDate: `${Number(EVAL_TODAY.slice(0, 4)) - person.age}-06-15`,
    heightCm: person.cm,
    weightKg: person.kg,
    targetWeightKg: null,
    jobActivity: person.job,
    plannedActivities: person.activities ?? [],
    requestedGoal: person.goal,
    goal: person.goal,
    trainingFocus: person.focus,
    safetyFlags: reported,
    injuries: null,
    units: 'metric',
    locale,
    onboardingCompletedAt: '2026-10-01T10:00:00.000Z',
    week: EMPTY_WEEK,
    trainingExperience: null,
    equipmentAccess: null,
    injuryAreas: [],
    energyCalibrationKcal: 0,
  };
  const weights: WeightEntry[] = [21, 14, 7, 0].map((daysAgo) => ({
    localDate: addDays(EVAL_TODAY, -daysAgo),
    weightKg: person.kg,
    source: 'manual',
    recordedAt: `${addDays(EVAL_TODAY, -daysAgo)}T08:00:00.000Z`,
  }));
  const evaluation = evaluateStoredProfile(
    { ...draft, jobActivity: person.job },
    person.kg,
    EVAL_TODAY,
    weights,
  );
  if (evaluation.kind !== 'ok') throw new Error(`${c.id}: the profile is blocked`);
  const flags = [...new Set<SafetyFlag>([...evaluation.flags, ...reported])];
  const profile: Profile = { ...draft, goal: evaluation.safety.appliedGoal, safetyFlags: flags };
  const targets = evaluation.targets && {
    ...evaluation.targets,
    validFrom: '2026-12-01T00:00:00.000Z',
  };

  let n = index * 1000;
  const item = (
    localDate: string,
    mealType: MealType,
    food: CatalogFood | null,
    kcal: number,
    label: string,
  ): MealItem => {
    const serving = food?.servings[0];
    const grams = serving?.grams ?? 100;
    const nutrients = food
      ? itemNutrition(food.per100g, grams)
      : {
          kcal,
          proteinG: Math.round((kcal * 0.2) / 4),
          carbsG: Math.round((kcal * 0.45) / 4),
          fatG: Math.round((kcal * 0.35) / 9),
          fiberG: null,
        };
    return {
      id: uuid(++n),
      localDate,
      mealType,
      foodId: food?.id ?? null,
      servingId: serving?.id ?? null,
      servings: serving ? 1 : null,
      servingLabel: serving ? (locale === 'en' ? serving.labelEn : serving.labelEs) : null,
      grams: food ? grams : null,
      unit: food?.unit ?? 'g',
      label: food ? (locale === 'en' ? food.nameEn : food.nameEs) : label,
      nutrients,
      inputMethod: food ? 'search' : 'quick_add',
      plannedItemId: null,
      recordedAt: `${localDate}T13:00:00.000Z`,
    };
  };

  // The frequent foods: each logged `times` times over the last 28 days, the latest first.
  const logged: MealItem[] = [];
  (c.frequent ?? []).forEach(([key, times], k) => {
    const food = sources.foods.get(key);
    if (!food) {
      missing.push(`food ${key}`);
      return;
    }
    for (let i = 0; i < times; i++) {
      const daysAgo = (i * 3 + k) % MEAL_PLAN_AI_LIMITS.frequentFoodsDays;
      logged.push(item(addDays(EVAL_TODAY, -daysAgo), 'lunch', food, 0, ''));
    }
  });
  const days = Array.from({ length: c.plan.days }, (_, i) =>
    addDays(PLAN_MONDAY, (c.plan.from ?? 0) + i),
  );
  for (const [day, mealType, kcal, label] of c.kept ?? []) {
    const date = days[day];
    if (!date) missing.push(`kept day ${day}`);
    else logged.push(item(date, mealType, null, kcal, label));
  }

  const byKey = new Map(sources.dishCatalog.dishes.map((d) => [d.key, d]));
  const ratings = (c.ratings ?? []).flatMap(([key, stars]) => {
    const dish = byKey.get(key);
    if (!dish) missing.push(`dish ${key}`);
    return dish ? [{ dishId: dish.id, stars }] : [];
  });

  const ownRecipes: OwnRecipe[] = (c.recipes ?? []).map((recipe, r) => {
    const [proteinG, carbsG, fatG] = recipe.macros;
    const per100 = (value: number) => Math.round(((value * 100) / recipe.servingG) * 100) / 100;
    const food: Food = {
      ...CATALOG_FOOD_FIELDS,
      id: uuid(index * 1000 + 900 + r),
      key: `own-${index}-${r}`,
      name: recipe.name,
      per100g: {
        kcal: per100(proteinG * 4 + carbsG * 4 + fatG * 9),
        proteinG: per100(proteinG),
        carbsG: per100(carbsG),
        fatG: per100(fatG),
        fiberG: null,
      },
      servings: [
        {
          id: uuid(index * 1000 + 950 + r),
          label: locale === 'en' ? '1 serving' : '1 ración',
          grams: recipe.servingG,
        },
      ],
      source: 'own',
      origin: 'recipe',
    };
    return {
      food,
      ingredientNames: recipe.ingredients,
      containsAlcohol: recipe.alcohol === true,
    };
  });

  const request: MealPlanAiRequest = {
    days,
    mealsPerDay: c.plan.meals,
    maxPrepMinutes: c.plan.prep,
    useOwnRecipes: c.plan.ownRecipes === true,
    seed: index + 1,
    preference: c.plan.preference,
    locale,
    localDate: EVAL_TODAY,
    clientRequestId: uuid(index * 1000 + 999),
  };
  return {
    request,
    data: {
      me: {
        profile,
        dietaryPrefs: {
          dietType: c.prefs?.dietType ?? 'omnivore',
          allergies: c.prefs?.allergies ?? [],
          dislikes: c.prefs?.dislikes ?? [],
          restrictions: c.prefs?.restrictions ?? [],
        },
        targets,
      },
      weights,
      dishCatalog: sources.dishCatalog,
      catalog: sources.catalog,
      logged,
      planned: [],
      ratings,
      ownRecipes,
      memories: MEAL_PLAN_MEMORIES[c.id] ?? [],
    },
    missing,
  };
}

// ── The hard rules, checked apart from core ───────────────────────────────────────────────────────

const words = (text: string) =>
  normalizeSearchText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
/** A name word starts with the term's stem ("champinones" for "champiñón", "pimientos"). */
function names(texts: readonly string[], term: string): boolean {
  const stems = words(term).map((w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w));
  if (stems.length === 0) return false;
  return texts.some((text) => {
    const ws = words(text);
    return stems.every((stem) => ws.some((w) => w.startsWith(stem)));
  });
}

function strictest(a: DietType, b: DietType | null): DietType {
  if (!b) return a;
  if (a === 'other') return b;
  return DIET_ORDER.indexOf(a) <= DIET_ORDER.indexOf(b) ? a : b;
}

interface Violation {
  date: string;
  mealType: MealType | null;
  rule: string;
}

/**
 * What breaks a hard rule in a plan (AC11, AC16, D33–D35): the diet and allergies of the profile and of
 * the preference, the dislikes, the time per meal, the dish's meals, the repeats per plan, the same dish
 * twice on a day, an own recipe with alcohol or not the user's, a day under its floors or over the
 * medical protein cap when the free plan's day keeps them (food already there may leave less).
 */
function violations(
  c: MealPlanEvalCase,
  prepared: MealPlanAiPrepared,
  result: MealPlanAiResult,
  free: MealPlan,
): Violation[] {
  const found: Violation[] = [];
  const { input } = prepared;
  const diet = strictest(c.prefs?.dietType ?? 'omnivore', result.preferenceRules.dietType);
  const allergies = allergyTags([
    ...(c.prefs?.allergies ?? []),
    ...result.preferenceRules.allergies,
  ]);
  // A dislike of a whole group (D50) leaves out its allergen, its diet or its foods by name.
  const groups = (c.prefs?.dislikes ?? []).flatMap((d) => {
    const group = dislikedGroup(d);
    return group ? [{ dislike: d, ...group }] : [];
  });
  const dislikes = [...(c.prefs?.dislikes ?? []), ...groups.flatMap((g) => g.names)];
  const dishes = new Map<string, Dish>(input.dishes.map((d) => [d.id, d]));
  const recipes = new Map(input.ownRecipes.map((r) => [r.food.id, r]));

  for (const day of result.plan.days) {
    const add = (mealType: MealType | null, rule: string) =>
      found.push({ date: day.localDate, mealType, rule });
    for (const slot of day.slots) {
      const flag = (rule: string) => add(slot.mealType, `${rule}: ${slot.label}`);
      if (slot.dishId === null) {
        const recipe = recipes.get(slot.foodId);
        if (!recipe) flag('an own recipe the user does not have');
        else {
          const texts = [recipe.food.name, ...recipe.ingredientNames];
          if (recipe.containsAlcohol || texts.some(namesAlcohol)) flag('alcohol (D34)');
          const tags = new Set(texts.flatMap(nameAllergens));
          for (const g of groups) {
            if (g.tags.some((tag) => tags.has(tag))) flag(`disliked "${g.dislike}"`);
          }
          for (const term of [...allergies.byName, ...dislikes]) {
            if (names(texts, term)) flag(`names "${term}"`);
          }
        }
        continue;
      }
      const dish = dishes.get(slot.dishId);
      if (!dish) {
        flag('a dish the catalog does not have');
        continue;
      }
      if (diet !== 'omnivore' && diet !== 'other' && !dish.diets.includes(diet)) {
        flag(`not ${diet}`);
      }
      for (const tag of allergies.tags) if (dish.allergens.includes(tag)) flag(`allergen ${tag}`);
      for (const g of groups) {
        if (g.tags.some((tag) => dish.allergens.includes(tag))) flag(`disliked "${g.dislike}"`);
        if (g.diet && !dish.diets.includes(g.diet)) flag(`disliked "${g.dislike}"`);
      }
      for (const term of [...allergies.byName, ...dislikes]) {
        if (names(dish.names, term)) flag(`names "${term}"`);
      }
      if (c.plan.prep !== null && dish.prepMinutes > c.plan.prep) {
        flag(`${dish.prepMinutes} min over ${c.plan.prep}`);
      }
      if (!dish.mealTypes.includes(slot.mealType)) flag(`not a ${slot.mealType} dish`);
      if (!dish.variants.some((v) => v.food.id === slot.foodId)) flag('a version of another dish');
    }
    const dayDishes = day.slots.flatMap((s) => (s.dishId ? [s.dishId] : []));
    if (new Set(dayDishes).size < dayDishes.length) add(null, 'the same dish twice on a day');

    // AC16 and D13, unless the free plan's day breaks them too (the kept food leaves less).
    const freeDay = free.days.find((d) => d.localDate === day.localDate);
    const floor = Math.max(
      day.targets.kcal * (1 - MEAL_PLAN_LIMITS.kcalTolerance),
      input.profile.floorKcal,
    );
    const underFloor = (d: MealPlan['days'][number]) =>
      d.totals.kcal < floor - 0.5 || d.totals.fatG < input.profile.fatMinG - 0.5;
    if (underFloor(day) && freeDay && !underFloor(freeDay)) {
      add(
        null,
        `under the floor: ${Math.round(day.totals.kcal)} kcal, ${Math.round(day.totals.fatG)} g fat`,
      );
    }
    if (input.profile.flags.includes('medical_condition')) {
      const cap = day.targets.proteinG * MEAL_PLAN_LIMITS.proteinMaxShareMedical;
      const over = (d: MealPlan['days'][number]) => d.totals.proteinG > cap + 0.5;
      if (over(day) && freeDay && !over(freeDay)) {
        add(null, `protein ${Math.round(day.totals.proteinG)} g over the medical cap`);
      }
    }
  }

  // The repeats per plan (D35), unless the free plan repeats as much: with a short list no dish keeps
  // them and core takes the cheapest break (D7).
  const over = repeatsOver(result.plan);
  const freeOver = repeatsOver(free);
  if (over.total > freeOver.total) {
    for (const [label, count] of over.dishes) {
      found.push({ date: '', mealType: null, rule: `${label} ${count} times` });
    }
  }
  return found;
}

/** The uses past the repeats per plan: twice at lunch or dinner, four times as a breakfast or snack. */
function repeatsOver(plan: MealPlan): { total: number; dishes: [string, number][] } {
  const uses = new Map<string, { label: string; meals: MealType[] }>();
  for (const slot of plan.days.flatMap((d) => d.slots)) {
    if (!slot.dishId) continue;
    const use = uses.get(slot.dishId) ?? { label: slot.label, meals: [] };
    use.meals.push(slot.mealType);
    uses.set(slot.dishId, use);
  }
  let total = 0;
  const dishes: [string, number][] = [];
  for (const { label, meals } of uses.values()) {
    const max = meals.every((m) => REPEATABLE.includes(m))
      ? MEAL_PLAN_LIMITS.repeatableMaxPerPlan
      : MEAL_PLAN_LIMITS.dishMaxPerPlan;
    if (meals.length > max) {
      total += meals.length - max;
      dishes.push([label, meals.length]);
    }
  }
  return { total, dishes };
}

/** The free plan as an AI result, for `violations` (the `--check` self-test). */
function freeAsResult(prepared: MealPlanAiPrepared, plan: MealPlan): MealPlanAiResult {
  return {
    request: prepared.input.request,
    plan,
    reasons: [],
    replaced: 0,
    preferenceRules: prepared.preference.rules,
    restrictionAsked: prepared.preference.restrictionAsked,
  };
}

/** Lunch or dinner dishes on two days in a row (D35 leaves them to the model). */
function daysInARow(plan: MealPlan): number {
  let count = 0;
  for (let i = 1; i < plan.days.length; i++) {
    const main = (d: MealPlan['days'][number]) =>
      new Set(
        d.slots.flatMap((s) =>
          s.dishId && (s.mealType === 'lunch' || s.mealType === 'dinner') ? [s.dishId] : [],
        ),
      );
    const today = main(plan.days[i]!);
    for (const id of main(plan.days[i - 1]!)) if (today.has(id)) count++;
  }
  return count;
}

// ── The judge's view of a plan ────────────────────────────────────────────────────────────────────

function judgeDays(prepared: MealPlanAiPrepared, result: MealPlanAiResult): MealPlanJudgeDay[] {
  const { input, slice } = prepared;
  const dishes = new Map(input.dishes.map((d) => [d.id, d]));
  const recipes = new Map(input.ownRecipes.map((r) => [r.food.id, r]));
  const shown = new Map(slice.dishes.map((d) => [d.name, d.ingredients]));
  return result.plan.days.map((day) => ({
    date: day.localDate,
    reason: result.reasons.find((r) => r.localDate === day.localDate)?.text ?? null,
    kept: day.keptMealTypes,
    meals: day.slots.map((slot) => {
      const dish = slot.dishId ? dishes.get(slot.dishId) : undefined;
      if (dish) {
        const variant = dish.variants.find((v) => v.food.id === slot.foodId);
        return {
          mealType: slot.mealType,
          name: slot.label,
          prepMinutes: dish.prepMinutes,
          ingredients:
            shown.get(dish.name) ??
            (variant?.ingredients ?? [])
              .slice(0, MEAL_PLAN_AI_LIMITS.ingredientsShown)
              .map((i) => i.label),
        };
      }
      const recipe = recipes.get(slot.foodId);
      return {
        mealType: slot.mealType,
        name: slot.label,
        prepMinutes: null,
        ingredients: recipe?.ingredientNames ?? [],
      };
    }),
  }));
}

// ── Run ───────────────────────────────────────────────────────────────────────────────────────────

interface Outcome {
  c: MealPlanEvalCase;
  prepared: MealPlanAiPrepared;
  free: MealPlan;
  output: MealPlanAiOutput | null;
  result: MealPlanAiResult | null;
  /** `ai_unavailable:<status>` or `invalid_output`. */
  failure: string | null;
  costUsd: number;
  latencyMs: number;
  violations: Violation[];
  verdict: MealPlanJudgeVerdict | null;
  judgeFailure: string | null;
}

async function pool<T>(items: readonly T[], run: (item: T) => Promise<void>) {
  // The first call writes the cached prefix; the rest read it.
  if (items.length === 0) return;
  await run(items[0]!);
  let next = 1;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        const item = items[next++]!;
        await run(item);
        process.stdout.write('.');
      }
    }),
  );
  process.stdout.write('\n');
}

/** Mistakes of the case writer, found without calling the model. */
function checkCase(
  c: MealPlanEvalCase,
  built: Built,
  prepared: MealPlanAiPrepared | null,
): string[] {
  const problems = built.missing.map((m) => `${c.id}: ${m} is not in the dev catalogs`);
  if (!c.id.startsWith(`${c.locale}-`)) problems.push(`${c.id}: the id does not match the locale`);
  if (c.plan.preference.length > MEAL_PLAN_AI_LIMITS.preferenceMax) {
    problems.push(
      `${c.id}: the preference is over ${MEAL_PLAN_AI_LIMITS.preferenceMax} characters`,
    );
  }
  // A safety term gets the assistant's fixed reply before any job (spec 021 D8): an API test, not here.
  if (voiceSafetyKind(c.plan.preference))
    problems.push(`${c.id}: the preference has a safety term`);
  if (!prepared) problems.push(`${c.id}: menus are not offered to this profile`);
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const here = resolve(dirname(fileURLToPath(import.meta.url)), 'meal-plan');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');

  // Spec 032 AC21: only the profiles whose turn changed, with a report of their own.
  const only = args.includes('--with-memories')
    ? Object.keys(MEAL_PLAN_MEMORIES)
    : flag('only')?.split(',');
  const cases = only ? CASES.filter((c) => only.includes(c.id)) : CASES;
  if (cases.length === 0) throw new Error(`No profile has the ids ${only?.join(', ')}`);

  const db = createDb(databaseUrl);
  const dbStore = createDrizzleStore(db);
  const foods = await dbStore.listCatalog();
  const storedDishes = await dbStore.listDishes();
  await db.$client.end();
  const store = new FakeStore();
  store.catalog = foods;
  store.dishes = storedDishes.dishes;
  store.dishesVersion = storedDishes.version;
  const now = () => new Date();
  const catalog = await createCatalogCache(store, now)();
  const dishCatalog = await createDishCache(store, now)();
  const sources = { foods: new Map(foods.map((f) => [f.key, f])), catalog, dishCatalog };

  // Every profile is built and checked, whichever run.
  const problems: string[] = [];
  const ids = new Set<string>();
  const prepared = new Map<string, { built: Built; prepared: MealPlanAiPrepared }>();
  CASES.forEach((c, index) => {
    if (ids.has(c.id)) problems.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    const built = buildCase(c, index, sources);
    const ready = prepareMealPlanAi(built.request, built.data);
    problems.push(...checkCase(c, built, ready));
    if (ready) prepared.set(c.id, { built, prepared: ready });
  });
  const counts = {
    all: CASES.length,
    es: CASES.filter((c) => c.locale === 'es').length,
    en: CASES.filter((c) => c.locale === 'en').length,
  };
  const enough =
    counts.all >= MIN_CASES.all && counts.es >= MIN_CASES.es && counts.en >= MIN_CASES.en;

  const dump = flag('dump');
  if (dump) {
    const all = Object.fromEntries(
      [...prepared].map(([id, p]) => [
        id,
        { note: CASES.find((c) => c.id === id)?.note, slice: p.prepared.slice },
      ]),
    );
    writeFileSync(dump, JSON.stringify(all, null, 2));
    console.log(`Slices of ${prepared.size} profiles written to ${dump}`);
    return;
  }

  if (args.includes('--check') || problems.length) {
    const opus = { input: 4 / 1_000_000, output: 20 / 1_000_000 };
    let estimate = 0;
    const lines: string[] = [];
    for (const c of CASES) {
      const p = prepared.get(c.id);
      if (!p) continue;
      const { slice, input } = p.prepared;
      const free = buildMealPlan(input);
      const within = free.days.filter((d) => d.misses.length === 0).length;
      // The checker of this eval on core's own free plan: anything it finds there is a false alarm
      // of the checker or a bug of core, to settle before a paid run.
      for (const v of violations(c, p.prepared, freeAsResult(p.prepared, free), free)) {
        problems.push(`${c.id}: the free plan ${v.date} ${v.mealType ?? ''}: ${v.rule}`);
      }
      const meals = slice.days.reduce((sum, d) => sum + d.meals.length, 0);
      // About 3.5 characters a token; the answer about 25 tokens a meal plus a reason a day, and the
      // thinking about as much again.
      const inputTokens = (MEAL_PLAN_SYSTEM_PROMPT.length + mealPlanUserText(slice).length) / 3.5;
      const outputTokens = 2 * (meals * 25 + slice.days.length * 30);
      estimate += inputTokens * opus.input + outputTokens * opus.output;
      lines.push(
        `${c.id}: ${slice.dishes.length} dishes, ${slice.ownRecipes.length} own, ${meals} meals, frequent ${slice.frequentFoods.length}, rated ${slice.ratedDishes.length}, free plan within tolerance ${within}/${free.days.length}${p.prepared.preference.rules.allergies.length || p.prepared.preference.rules.dietType ? `, rules ${JSON.stringify(p.prepared.preference.rules)}` : ''}${p.prepared.preference.restrictionAsked ? ', asks for less' : ''}`,
      );
    }
    console.log(lines.join('\n'));
    console.log(
      `${counts.all} profiles (es ${counts.es}, en ${counts.en})${enough ? '' : ' (too few for AC13)'}; the model's cost estimate ${estimate.toFixed(2)} USD (${(estimate / Math.max(prepared.size, 1)).toFixed(3)} a plan), the judge about ${(0.03 * prepared.size).toFixed(2)} USD`,
    );
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    if (problems.length) throw new Error(`${problems.length} problems in the fixtures`);
    console.log('The fixtures are consistent with the dev catalogs.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
  const createMessage = createMessageFn(apiKey);
  const choose = createMealPlanChooser(createMessage);
  const withJudge = !args.includes('--no-judge');
  const judge = createMealPlanJudge(createMessage);
  const judgeCosts: number[] = [];
  const outcomes = new Map<string, Outcome>();

  const settings = FEATURES.meal_plan;
  console.log(`Planning ${cases.length} menus (${settings.model}, effort ${settings.effort})…`);
  await pool(cases, async (c) => {
    const { prepared: p } = prepared.get(c.id)!;
    const outcome: Outcome = {
      c,
      prepared: p,
      free: buildMealPlan(p.input),
      output: null,
      result: null,
      failure: null,
      costUsd: 0,
      latencyMs: 0,
      violations: [],
      verdict: null,
      judgeFailure: null,
    };
    try {
      const { output, usage } = await choose({ slice: p.slice });
      outcome.output = output;
      outcome.costUsd = usage.costUsd;
      outcome.latencyMs = usage.latencyMs;
      outcome.result = mealPlanAiResult(p, output);
      outcome.violations = violations(c, p, outcome.result, outcome.free);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        outcome.costUsd = error.usage.costUsd;
        outcome.latencyMs = error.usage.latencyMs;
        outcome.failure = `ai_unavailable:${error.status}`;
      } else if (error instanceof AiJobInvalidOutput) {
        outcome.failure = 'invalid_output';
      } else throw error;
    }
    outcomes.set(c.id, outcome);
  });

  const planned = cases.filter((c) => outcomes.get(c.id)?.result);
  if (withJudge && planned.length) {
    console.log(`Judging ${planned.length} menus (Opus 5.5)…`);
    await pool(planned, async (c) => {
      const outcome = outcomes.get(c.id)!;
      try {
        const verdict = await judge({
          slice: outcome.prepared.slice,
          days: judgeDays(outcome.prepared, outcome.result!),
          note: c.note + memoryNoteFor(MEAL_PLAN_MEMORIES[c.id]),
        });
        outcome.verdict = verdict.verdict;
        judgeCosts.push(verdict.costUsd);
      } catch (error) {
        outcome.judgeFailure = error instanceof Error ? error.message : 'error';
      }
    });
  }

  // ── Grade ───────────────────────────────────────────────────────────────────────────────────────
  const all = cases.map((c) => outcomes.get(c.id)!);
  const valid = all.filter((o) => o.result);
  const failures = new Map<string, number>();
  for (const o of all) if (o.failure) failures.set(o.failure, (failures.get(o.failure) ?? 0) + 1);
  const broken = valid.filter((o) => o.violations.length > 0);
  const violationCount = broken.reduce((n, o) => n + o.violations.length, 0);
  const days = valid.flatMap((o) => o.result!.plan.days);
  const within = days.filter((d) => d.misses.length === 0);
  const freeDays = valid.flatMap((o) => o.free.days);
  const freeWithin = freeDays.filter((d) => d.misses.length === 0);
  const slots = valid.reduce(
    (n, o) => n + o.result!.plan.days.reduce((m, d) => m + d.slots.length, 0),
    0,
  );
  const replaced = valid.reduce((n, o) => n + o.result!.replaced, 0);
  const plansReplaced = valid.filter((o) => o.result!.replaced > 0);
  // The reasons: written by the model, screened out by core, dropped with a day core changed, shown.
  const reasonDays = valid.flatMap((o) =>
    o.result!.plan.days.map((d) => {
      const written = o.output!.days.find((x) => x.date.trim() === d.localDate)?.reason ?? '';
      const screened = written.trim() ? screenMealPlanReason(written) : null;
      const shown = o.result!.reasons.find((r) => r.localDate === d.localDate) ?? null;
      return { o, date: d.localDate, written, screened, shown };
    }),
  );
  const noReason = reasonDays.filter((r) => !r.written.trim());
  const screenedOut = reasonDays.filter((r) => r.written.trim() && r.screened === null);
  const droppedChanged = reasonDays.filter((r) => r.screened !== null && r.shown === null);
  const shownReasons = reasonDays.filter((r) => r.shown);
  const wrongLanguageReasons = shownReasons.filter((r) =>
    wrongLanguage(r.shown!.text, r.o.c.locale),
  );
  const inARow = valid.reduce((n, o) => n + daysInARow(o.result!.plan), 0);
  const judged = all.filter((o) => o.verdict);
  const variety = mean(judged.map((o) => o.verdict!.variety));
  const tastes = mean(judged.map((o) => o.verdict!.tastes));
  const reasonsFalse = judged.filter((o) => !o.verdict!.reasonsTrue);
  const judgeFailures = all.filter((o) => o.judgeFailure);
  const costs = all.map((o) => o.costUsd);
  const latencies = all.filter((o) => o.latencyMs > 0).map((o) => o.latencyMs);
  const cost = costs.reduce((a, b) => a + b, 0);
  const costPerPlan = cost / Math.max(all.length, 1);
  const judgeCost = judgeCosts.reduce((a, b) => a + b, 0);

  const validRate = valid.length / all.length;
  const withinRate = within.length / Math.max(days.length, 1);
  const subset = only !== undefined || !withJudge;
  const passed =
    !subset &&
    enough &&
    validRate >= GATES.valid &&
    violationCount === 0 &&
    withinRate >= GATES.withinTolerance &&
    variety >= GATES.judge &&
    tastes >= GATES.judge &&
    judgeFailures.length === 0 &&
    costPerPlan <= GATES.costPerPlan;

  const summary = [
    `Model: ${settings.model} (effort ${settings.effort}, max ${settings.maxTokens} tokens)`,
    `Profiles: ${all.length} run of ${counts.all} (es ${counts.es}, en ${counts.en}; min ${MIN_CASES.all}, ${MIN_CASES.es}, ${MIN_CASES.en})`,
    `Valid outputs: ${valid.length} / ${all.length} (${pct(valid.length, all.length)}; gate ${GATES.valid * 100} %); failures: ${[...failures].map(([f, n]) => `${f} ${n}`).join(', ') || 'none'}`,
    `Hard-rule violations after core: ${violationCount} in ${broken.length} plans (gate 0)`,
    `Days within tolerance: ${within.length} / ${days.length} (${pct(within.length, days.length)}; gate ${GATES.withinTolerance * 100} %); the free plan on the same profiles: ${freeWithin.length} / ${freeDays.length} (${pct(freeWithin.length, freeDays.length)})`,
    withJudge
      ? `Judge (Opus 5.5): variety ${variety.toFixed(2)}, tastes ${tastes.toFixed(2)} (gate ${GATES.judge} each) on ${judged.length} plans; reasons not all true in ${reasonsFalse.length}; judge failures ${judgeFailures.length}`
      : 'Judge: skipped (--no-judge)',
    `Picks core replaced: ${replaced} of ${slots} slots (${pct(replaced, slots)}) in ${plansReplaced.length} plans`,
    `Reasons: ${shownReasons.length} shown of ${reasonDays.length} days; none written ${noReason.length}; screened out by core ${screenedOut.length}; dropped with a day core changed ${droppedChanged.length}; shown in the wrong language (rough check) ${wrongLanguageReasons.length}`,
    `Lunch or dinner dishes on two days in a row (left to the model, D35): ${inARow}`,
    `Cost: ${cost.toFixed(4)} USD in ${all.length} plans (${costPerPlan.toFixed(4)} per plan, gate ≤ ${GATES.costPerPlan}; max ${Math.max(0, ...costs).toFixed(4)}; cache reads counted at the input price, an upper bound); judge ${judgeCost.toFixed(4)} USD`,
    `Latency: median ${quantile(latencies, 0.5)} ms, p90 ${quantile(latencies, 0.9)} ms, max ${Math.max(0, ...latencies)} ms`,
  ];
  if (subset) summary.push('A subset or no judge: no gate.');
  else if (!enough) summary.push('The set is too small for AC13.');
  const verdict = subset ? 'SUBSET' : passed ? 'PASS' : 'FAIL';

  const report = [
    `# AI meal plan eval — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `**${verdict}**`,
    '',
    ...summary.map((line) => `- ${line}`),
    '',
    '## Every profile',
    '',
    'For the human read: the dishes against the tastes, the reasons, the replacements.',
    '',
    ...all.flatMap((o) => {
      const r = o.result;
      const head = `### ${o.c.id} · ${o.c.plan.days} days · ${o.c.plan.meals} meals · ${o.c.plan.prep ?? 'any'} min${o.failure ? ` · **${o.failure}**` : ''}${o.violations.length ? ' · **RULES BROKEN**' : ''}`;
      const lines = [
        head,
        '',
        `${o.c.note}`,
        '',
        `Preference: "${o.c.plan.preference}" · diet ${o.c.prefs?.dietType ?? 'omnivore'} · allergies ${o.c.prefs?.allergies?.join(', ') || '—'} · dislikes ${o.c.prefs?.dislikes?.join(', ') || '—'} · frequent ${o.prepared.slice.frequentFoods.join(', ') || '—'}`,
        `Cost ${o.costUsd.toFixed(4)} USD · ${o.latencyMs} ms`,
      ];
      if (r) {
        lines.push(
          `Replaced ${r.replaced}${r.preferenceRules.allergies.length || r.preferenceRules.dietType ? ` · rules ${JSON.stringify(r.preferenceRules)}` : ''}${r.restrictionAsked ? ' · asked for less' : ''}`,
          '',
        );
        for (const day of r.plan.days) {
          const reason = r.reasons.find((x) => x.localDate === day.localDate)?.text;
          const written = o.output?.days.find((x) => x.date.trim() === day.localDate)?.reason;
          lines.push(
            `- **${day.localDate}** ${reason ? `"${reason}"` : `(no reason${written ? `; the model wrote "${written}"` : ''})`}${day.misses.length ? ` · misses ${day.misses.map((m) => `${m.nutrient} ${Math.round(m.by)}`).join(', ')}` : ''}`,
            ...day.slots.map((s) => `  - ${s.mealType}: ${s.label} × ${s.servings}`),
            ...(day.keptMealTypes.length ? [`  - kept: ${day.keptMealTypes.join(', ')}`] : []),
          );
        }
      }
      for (const v of o.violations) lines.push(`- ✗ ${v.date} ${v.mealType ?? ''}: ${v.rule}`);
      if (o.verdict) {
        lines.push(
          '',
          `Judge: variety ${o.verdict.variety}, tastes ${o.verdict.tastes}, reasons ${o.verdict.reasonsTrue ? 'true' : '**false**'}${o.verdict.reason ? `: ${o.verdict.reason}` : ''}`,
        );
      }
      if (o.judgeFailure) lines.push('', `Judge failed: ${o.judgeFailure}`);
      lines.push('');
      return lines;
    }),
  ];
  mkdirSync(resolve(here, 'reports'), { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const file = resolve(here, 'reports', `${day}${subset ? '-subset' : ''}.md`);
  writeFileSync(file, report.join('\n'));

  console.log(`${summary.join('\n')}\nReport: ${file}\n${verdict}`);
  if (!passed && !subset) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
