import { z } from 'zod';
import {
  FOOD_LOG_LIMITS,
  FoodSchema,
  MealTypeSchema,
  NutrientsSchema,
  PortionSchema,
  RecipeIngredientSchema,
  type MealType,
} from './food';
import { IsoDateSchema, LocaleSchema } from './profile';

/**
 * Meal plans (spec 025): the dish catalog (part a), the plan `@pt/core` builds on the device from it
 * (part b) and, in E7, the plan the AI chooses (part c).
 */

/** The meals a plan fills, by how many the user eats a day (Assumptions: meal structure). */
export const MEAL_PLAN_MEALS = {
  3: ['breakfast', 'lunch', 'dinner'],
  4: ['breakfast', 'lunch', 'afternoon_snack', 'dinner'],
  5: ['breakfast', 'mid_morning', 'lunch', 'afternoon_snack', 'dinner'],
} as const satisfies Record<number, readonly MealType[]>;

export const MEALS_PER_DAY = [3, 4, 5] as const;
export const MealsPerDaySchema = z.union([z.literal(3), z.literal(4), z.literal(5)]);
export type MealsPerDay = z.infer<typeof MealsPerDaySchema>;

/** The time per meal the form offers, in minutes; null is "any" (AC4). */
export const PREP_MINUTES_OPTIONS = [15, 30, 45] as const;

/** Limits and rules of a meal plan (Assumptions, AC1, AC5–AC7, AC16). */
export const MEAL_PLAN_LIMITS = {
  daysMin: 1,
  daysMax: 7,
  defaultMealsPerDay: 4 as MealsPerDay,
  /** The share of the day's kcal each meal aims at, by meals per day (the professional reviews it). */
  kcalSplit: {
    3: { breakfast: 0.3, lunch: 0.4, dinner: 0.3 },
    4: { breakfast: 0.25, lunch: 0.35, afternoon_snack: 0.1, dinner: 0.3 },
    5: { breakfast: 0.2, mid_morning: 0.1, lunch: 0.3, afternoon_snack: 0.1, dinner: 0.3 },
  } as const satisfies Record<MealsPerDay, Partial<Record<MealType, number>>>,
  /** A dish portion, in servings of the dish (D1: the food log takes quarters). */
  servingsMin: 0.5,
  servingsMax: 2,
  servingsStep: FOOD_LOG_LIMITS.servingsStep,
  /** A day is within tolerance at ±5 % of its kcal, never under `max(target × 0.95, floor)`. */
  kcalTolerance: 0.05,
  /** Protein between 90 % and 130 % of its target. */
  proteinMinShare: 0.9,
  proteinMaxShare: 1.3,
  /** With a medical condition the plan aims at the protein target and stays under this (D13). */
  proteinMaxShareMedical: 1.1,
  /** Carbohydrates and fat within ±20 %; fat never under the targets' fat minimum. */
  carbsTolerance: 0.2,
  fatTolerance: 0.2,
  /** Variety: a dish at most twice in a plan, never on two days in a row… */
  dishMaxPerPlan: 2,
  /** …except breakfasts and snacks, up to four times. */
  repeatableMaxPerPlan: 4,
  /** "Cambiar": this many alternatives for a slot, best first (AC7). */
  alternatives: 3,
  /** Curation of a dish (Assumptions). */
  dishIngredientsMax: 8,
  dishVariantsMax: 4,
  prepMinutesMin: 1,
  prepMinutesMax: 240,
  /** The preference text of the AI plan (part c, AC10). */
  preferenceMax: 200,
} as const;

/** The 14 EU allergens (Regulation 1169/2011, Annex II) as Open Food Facts tags. */
export const EU_ALLERGENS = [
  'en:gluten',
  'en:crustaceans',
  'en:eggs',
  'en:fish',
  'en:peanuts',
  'en:soybeans',
  'en:milk',
  'en:nuts',
  'en:celery',
  'en:mustard',
  'en:sesame-seeds',
  'en:sulphur-dioxide-and-sulphites',
  'en:lupin',
  'en:molluscs',
] as const;
export const EuAllergenSchema = z.enum(EU_ALLERGENS);
export type EuAllergen = z.infer<typeof EuAllergenSchema>;

/** Where a dish ingredient comes from, for the diets a dish fits (AC1). */
export const DietOriginSchema = z.enum(['plant', 'dairy_egg', 'fish', 'meat']);
export type DietOrigin = z.infer<typeof DietOriginSchema>;

/** The diets a dish can fit: the profile's diets but `other`. */
export const DishDietSchema = z.enum(['omnivore', 'pescatarian', 'vegetarian', 'vegan']);
export type DishDiet = z.infer<typeof DishDietSchema>;

/**
 * The versions of a dish by goal: `balanced` (the base), `high_protein`, `light` (fewer kcal, same
 * volume) and `energy` (more carbohydrate). Each is a catalog recipe of origin `dish`.
 */
export const DISH_VARIANTS = ['balanced', 'high_protein', 'light', 'energy'] as const;
export const DishVariantSchema = z.enum(DISH_VARIANTS);
export type DishVariant = z.infer<typeof DishVariantSchema>;

/** One version of a dish: the food it is (values per 100 g, "1 ración") and its ingredients. */
export const DishVariantInfoSchema = z.object({
  variant: DishVariantSchema,
  food: FoodSchema,
  /** In the order of the recipe, with the snapshot of each portion. */
  ingredients: z.array(RecipeIngredientSchema),
});
export type DishVariantInfo = z.infer<typeof DishVariantInfoSchema>;

/** A dish of the catalog in the requested locale (AC3). */
export const DishSchema = z.object({
  id: z.uuid(),
  /** Stable key from the CSV (`pollo-al-curry`). */
  key: z.string(),
  name: z.string(),
  /**
   * Every name of the dish and of its ingredients in es and en, for the allergy and dislike checks:
   * a user may type "piña" with the app in English.
   */
  names: z.array(z.string()),
  /** Short steps, in order. */
  steps: z.array(z.string()),
  /** The meals it suits. */
  mealTypes: z.array(MealTypeSchema).min(1),
  diets: z.array(DishDietSchema),
  /** Curated EU-14 allergens, traces included; empty means "none of the 14". */
  allergens: z.array(EuAllergenSchema),
  prepMinutes: z
    .number()
    .int()
    .min(MEAL_PLAN_LIMITS.prepMinutesMin)
    .max(MEAL_PLAN_LIMITS.prepMinutesMax),
  /** Not advised in pregnancy (AESAN; AC15). */
  pregnancyAvoid: z.boolean(),
  /** `balanced` first, then in the order of `DISH_VARIANTS`. */
  variants: z.array(DishVariantInfoSchema).min(1).max(MEAL_PLAN_LIMITS.dishVariantsMax),
});
export type Dish = z.infer<typeof DishSchema>;

export const DishListQuerySchema = z.object({ locale: LocaleSchema.default('es') });
export type DishListQuery = z.infer<typeof DishListQuerySchema>;

/** `GET /dishes`: the whole catalog, cached on the device for the plan built offline. */
export const DishListResponseSchema = z.object({
  /** Changes when the dishes change (source version and row count). */
  version: z.string(),
  dishes: z.array(DishSchema),
});
export type DishListResponse = z.infer<typeof DishListResponseSchema>;

export const DishIdParamSchema = z.object({ id: z.uuid() });
export const DishResponseSchema = z.object({ dish: DishSchema });
export type DishResponse = z.infer<typeof DishResponseSchema>;

/** Who chooses the dishes of a plan: `core` (free), `ai` (premium, part c). */
export const MealPlanModeSchema = z.enum(['core', 'ai']);
export type MealPlanMode = z.infer<typeof MealPlanModeSchema>;

/** The "Proponer menú" form (AC4). */
export const MealPlanRequestSchema = z.object({
  days: z
    .array(IsoDateSchema)
    .min(MEAL_PLAN_LIMITS.daysMin)
    .max(MEAL_PLAN_LIMITS.daysMax)
    .refine((days) => new Set(days).size === days.length, { message: 'repeated day' }),
  mealsPerDay: MealsPerDaySchema,
  /** The longest preparation per meal, in minutes; null is "any". */
  maxPrepMinutes: z.union([z.literal(15), z.literal(30), z.literal(45)]).nullable(),
  /** Use the user's own recipes (spec 020) too. */
  useOwnRecipes: z.boolean(),
  /** The same request and seed always give the same plan (AC6). */
  seed: z.number().int().min(0),
});
export type MealPlanRequest = z.infer<typeof MealPlanRequestSchema>;

/** Energy and macros without fiber: a day's targets, totals and misses. */
export const MacroTotalsSchema = z.object({
  kcal: z.number(),
  proteinG: z.number(),
  carbsG: z.number(),
  fatG: z.number(),
});
export type MacroTotals = z.infer<typeof MacroTotalsSchema>;

/** One meal of a proposed day: a dish variant (or an own recipe) and its portion. */
export const MealPlanSlotSchema = z.object({
  mealType: MealTypeSchema,
  foodId: z.uuid(),
  /** Null for an own recipe. */
  dishId: z.uuid().nullable(),
  variant: DishVariantSchema.nullable(),
  /** "Pollo al curry · alto en proteína". */
  label: z.string(),
  servings: z
    .number()
    .min(MEAL_PLAN_LIMITS.servingsMin)
    .max(MEAL_PLAN_LIMITS.servingsMax)
    .multipleOf(MEAL_PLAN_LIMITS.servingsStep),
  /** The planned item's portion: `servings` of the food's "1 ración". */
  portion: PortionSchema,
  /** The portion's values. */
  nutrients: NutrientsSchema,
});
export type MealPlanSlot = z.infer<typeof MealPlanSlotSchema>;

/** A nutrient of a day outside its tolerance, and by how much (kcal or g; negative: short of it). */
export const MealPlanMissSchema = z.object({
  nutrient: z.enum(['kcal', 'protein', 'carbs', 'fat']),
  by: z.number(),
});
export type MealPlanMiss = z.infer<typeof MealPlanMissSchema>;

export const MealPlanDaySchema = z.object({
  localDate: IsoDateSchema,
  slots: z.array(MealPlanSlotSchema),
  /** The meals of the day kept as they were: logged or planned food already there. */
  keptMealTypes: z.array(MealTypeSchema),
  /** What that food already brings. */
  kept: MacroTotalsSchema,
  /** The day's targets in use. */
  targets: MacroTotalsSchema,
  /** Kept food and slots together. */
  totals: MacroTotalsSchema,
  /** Empty when the day is within tolerance (AC5). */
  misses: z.array(MealPlanMissSchema),
});
export type MealPlanDay = z.infer<typeof MealPlanDaySchema>;

/**
 * What the preview says besides the days: an allergy checked only by name (AC9); the user's own
 * recipes, checked against the allergies and the diet only by name (D4); the profile's other
 * restrictions, which the plan does not check (D5); a diet "other" (D12); a medical condition (AC15);
 * a meal no dish fits.
 */
export const MealPlanNoteSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('allergy_by_name'), term: z.string() }),
  z.object({ kind: z.literal('own_recipes_by_name') }),
  z.object({ kind: z.literal('restrictions_unchecked'), terms: z.array(z.string()).min(1) }),
  /** The profile's diet is "other": the plan does not know what to leave out (D12). */
  z.object({ kind: z.literal('diet_unchecked') }),
  z.object({ kind: z.literal('medical_condition') }),
  z.object({ kind: z.literal('no_dish'), mealType: MealTypeSchema }),
]);
export type MealPlanNote = z.infer<typeof MealPlanNoteSchema>;

export const MealPlanSchema = z.object({
  days: z.array(MealPlanDaySchema),
  notes: z.array(MealPlanNoteSchema),
});
export type MealPlan = z.infer<typeof MealPlanSchema>;
