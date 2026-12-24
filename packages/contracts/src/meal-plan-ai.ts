import { z } from 'zod';
import { AiJobStartFieldsSchema } from './ai-jobs';
import { MealTypeSchema } from './food';
import {
  DishVariantSchema,
  MEAL_PLAN_LIMITS,
  MacroTotalsSchema,
  MealPlanRequestSchema,
  MealPlanSchema,
} from './meal-plan';
import { MemoryNoteSchema } from './memory';
import { DietTypeSchema, IsoDateSchema, LocaleSchema } from './profile';
import { VoiceSafetyKindSchema } from './voice';

/**
 * The AI meal plan (spec 025 part c, E7): Claude Opus 5.5 chooses a dish variant for each meal from the
 * dishes the user may eat, with their tastes; `@pt/core` scales every portion and replaces any pick that
 * breaks a hard rule with the free plan's (AC11). It runs as an AI job (spec 028, ADR 009).
 */
export const MEAL_PLAN_AI_LIMITS = {
  /** The preference text of the form (AC10). */
  preferenceMax: MEAL_PLAN_LIMITS.preferenceMax,
  /** A day's reason ("Platos que repites a menudo"); a longer one is cut at a word. */
  reasonMax: 140,
  /** The foods the user logs most, from the last `frequentFoodsDays` days. */
  frequentFoods: 15,
  frequentFoodsDays: 28,
  /** The dishes the user rated (spec 026) the model sees, best and worst first. */
  ratedDishes: 20,
  /** The ingredients shown per dish, the heaviest first. */
  ingredientsShown: 5,
} as const;

/** "Proponer menú" with the AI (AC10): the form, a preference text, the locale and a request id. */
export const MealPlanAiRequestSchema = MealPlanRequestSchema.extend({
  /** "cenas rápidas entre semana"; empty: none. */
  preference: z.string().trim().max(MEAL_PLAN_AI_LIMITS.preferenceMax),
  /** The language of the dish names and of the reasons. */
  locale: LocaleSchema,
  /** The device's date: the days must be within the plan horizon from it (spec 013 AC1). */
  localDate: IsoDateSchema,
}).extend(AiJobStartFieldsSchema.shape);
export type MealPlanAiRequest = z.infer<typeof MealPlanAiRequestSchema>;

/** A dish version as the model sees it: a short ref and its values for one serving. */
export const MealPlanAiVariantSchema = MacroTotalsSchema.extend({
  /** `d12p`: the dish's ref and the variant's letter (b, p, l, e). */
  ref: z.string(),
  variant: DishVariantSchema,
});
export type MealPlanAiVariant = z.infer<typeof MealPlanAiVariantSchema>;

/** A dish the user may eat, as the model sees it (the hard rules already applied by `@pt/core`). */
export const MealPlanAiDishSchema = z.object({
  /** `d12`. */
  ref: z.string(),
  name: z.string(),
  mealTypes: z.array(MealTypeSchema).min(1),
  prepMinutes: z.number().int(),
  /** The heaviest ingredients of the `balanced` version, at most `ingredientsShown`. */
  ingredients: z.array(z.string()),
  variants: z.array(MealPlanAiVariantSchema).min(1),
});
export type MealPlanAiDish = z.infer<typeof MealPlanAiDishSchema>;

/** One of the user's recipes (spec 020), when the form asks for them: any meal, one serving. */
export const MealPlanAiRecipeSchema = MacroTotalsSchema.extend({
  /** `r3`. */
  ref: z.string(),
  name: z.string(),
});
export type MealPlanAiRecipe = z.infer<typeof MealPlanAiRecipeSchema>;

/** A day to fill: its open meals, each with the kcal it aims at (the day's split). */
export const MealPlanAiDaySlotsSchema = z.object({
  date: IsoDateSchema,
  meals: z.array(z.object({ mealType: MealTypeSchema, kcalAim: z.number().int().min(0) })),
});
export type MealPlanAiDaySlots = z.infer<typeof MealPlanAiDaySlotsSchema>;

/**
 * What the model sees (AC10), stored as the job's snapshot: never the name, email, age, weight,
 * allergies or safety flags. The dishes are already those the diet, the allergies, the dislikes and
 * the time allow, with the variants the profile allows.
 */
export const MealPlanAiSliceSchema = z.object({
  locale: LocaleSchema,
  /** The day's targets in use (the same every day). */
  targets: MacroTotalsSchema,
  days: z.array(MealPlanAiDaySlotsSchema).min(1),
  /** The variant the profile prefers (`preferredVariant`). */
  preferredVariant: DishVariantSchema,
  maxPrepMinutes: z.number().int().nullable(),
  preference: z.string(),
  /** The confirmed memories this feature reads (spec 032 AC14); `preference` wins over them. */
  memories: z.array(MemoryNoteSchema),
  dislikes: z.array(z.string()),
  /** The foods the user logs most, most logged first. */
  frequentFoods: z.array(z.string()),
  /** The dishes the user rated, among `dishes`. */
  ratedDishes: z.array(z.object({ ref: z.string(), stars: z.number().int().min(1).max(5) })),
  dishes: z.array(MealPlanAiDishSchema),
  ownRecipes: z.array(MealPlanAiRecipeSchema),
});
export type MealPlanAiSlice = z.infer<typeof MealPlanAiSliceSchema>;

/**
 * The model's answer: a ref per meal and a short reason per day. Loose on purpose (strings, no
 * lengths): `@pt/core` checks every ref, date and reason (AC11).
 */
export const MealPlanAiOutputSchema = z.object({
  days: z.array(
    z.object({
      date: z.string(),
      /** Why these dishes, for the user, in the slice's locale. */
      reason: z.string(),
      meals: z.array(z.object({ mealType: MealTypeSchema, ref: z.string() })),
    }),
  ),
});
export type MealPlanAiOutput = z.infer<typeof MealPlanAiOutputSchema>;

/** A day's reason as the preview shows it (AC10). */
export const MealPlanAiReasonSchema = z.object({
  localDate: IsoDateSchema,
  text: z.string().min(1).max(MEAL_PLAN_AI_LIMITS.reasonMax),
});
export type MealPlanAiReason = z.infer<typeof MealPlanAiReasonSchema>;

/** The result of a `meal_plan` job (AC10, AC11): the plan as the preview shows it. */
/**
 * What the preference rules out (review D33): allergies and intolerances it names with a cue ("sin
 * gluten", "alergia al marisco"), as their words, and a stricter diet ("soy vegana", "sin carne").
 * They are hard rules of this plan only; the preview asks to add them to the profile.
 */
export const MealPlanAiPreferenceRulesSchema = z.object({
  allergies: z.array(z.string().min(1).max(40)).max(14),
  dietType: DietTypeSchema.nullable(),
});
export type MealPlanAiPreferenceRules = z.infer<typeof MealPlanAiPreferenceRulesSchema>;

export const MealPlanAiResultSchema = z.object({
  /** The form's request, so the device can change the plan ("Cambiar", "Otra propuesta"). */
  request: MealPlanRequestSchema,
  plan: MealPlanSchema,
  reasons: z.array(MealPlanAiReasonSchema),
  /**
   * The slots `@pt/core` did not take from the model: a broken rule, an unknown ref, a dish past the
   * plan's repeats, or a change to keep the day's floors (AC16).
   */
  replaced: z.number().int().min(0),
  /** Applied to the plan and to its changes on the device ("Cambiar", "Otra propuesta"). */
  preferenceRules: MealPlanAiPreferenceRulesSchema,
  /** The preference asked for less ("solo 1000 kcal", "ayuno"): "El menú sigue tus objetivos" (D36). */
  restrictionAsked: z.boolean(),
});
export type MealPlanAiResult = z.infer<typeof MealPlanAiResultSchema>;

/**
 * 200 of `POST /me/meal-plans/ai` when the preference has a safety term (spec 021 D8): no job starts,
 * the app shows the assistant's fixed reply. 202 is the job (`AiJobStartResponseSchema`).
 */
export const MealPlanAiSafetyResponseSchema = z.object({
  status: z.literal('safety'),
  kind: VoiceSafetyKindSchema,
  /** The API set `ed_soft_stop` or recorded a signal (spec 015 AC11): the app refetches `/me`. */
  flagsChanged: z.boolean(),
});
export type MealPlanAiSafetyResponse = z.infer<typeof MealPlanAiSafetyResponseSchema>;

// ── The eval's judge (AC13) ──────────────────────────────────────────────────────────────────────

/**
 * What the LLM judge of the meal plan eval says about one AI menu (AC13). Eval-only: it never reaches
 * the app. The gate is an average of 4 of 5 for `variety` and for `tastes`.
 */
export const MealPlanJudgeVerdictSchema = z.object({
  /** 1–5: dishes, main foods and cooking styles vary over the days, and within each day. */
  variety: z.number().int().min(1).max(5),
  /** 1–5: the menu follows the preference, leans on the foods logged most and the dishes rated well. */
  tastes: z.number().int().min(1).max(5),
  /** Every reason shown is true of its day's dishes and of what the user asked. */
  reasonsTrue: z.boolean(),
  /** One or two short sentences on what lowers a score, in English; empty when nothing does. */
  reason: z.string(),
});
export type MealPlanJudgeVerdict = z.infer<typeof MealPlanJudgeVerdictSchema>;
