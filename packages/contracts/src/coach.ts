import { z } from 'zod';
import {
  AssistantJudgeVerdictSchema,
  AssistantReadingSchema,
  DisplayWeightSchema,
} from './assistant';
import { IsoDateSchema } from './profile';
import { MuscleGroupSchema } from './training';

/**
 * The coach (spec 033): the premium side of "Preguntar". Claude reads the assistant's slice plus what it
 * asks for with four read-only tools (`get_user_stats`, `get_guideline`, `search_foods`,
 * `search_exercises`), and explains and guides with sources. It changes nothing and stores nothing.
 */

/** How far back and how full a week must be (provisional: the 4 days wait for the professional review). */
export const COACH_STATS_RULES = {
  /** Names of the most logged exercises in `training`, so the coach knows which ones to ask about. */
  topExercises: 6,
  /** Weeks a request may ask for, the current one included. */
  weeksMax: 12,
  /** A week with fewer days of food logged is incomplete and stays out of the averages. */
  fullFoodDays: 4,
  /** A week with fewer nights noted stays out of the sleep comparison. */
  minNights: 4,
  /** A topic with fewer usable weeks is `not_enough`. */
  minWeeks: 2,
  /** The first and the last blocks compared hold up to this many weeks, and never overlap. */
  blockWeeks: 4,
} as const;

// ── What the tools take (written by the model, so a null field reads as absent) ───────────────────

export const CoachStatsTopicSchema = z.enum(['food', 'weight', 'training', 'sleep', 'exercise']);
export type CoachStatsTopic = z.infer<typeof CoachStatsTopicSchema>;

export const GetUserStatsInputSchema = z
  .object({
    topic: CoachStatsTopicSchema,
    weeks: z.number().int().min(1).max(COACH_STATS_RULES.weeksMax).nullish(),
    /** For `exercise`: its name as the person says it. */
    exercise: z.string().trim().min(2).max(80).nullish(),
  })
  .refine((input) => input.topic !== 'exercise' || input.exercise != null, {
    path: ['exercise'],
    message: 'Name the exercise.',
  });
export type GetUserStatsInput = z.infer<typeof GetUserStatsInputSchema>;

/** The nutrients `search_foods` can rank by: the ones a person tries to reach, never the lowest kcal. */
export const CoachNutrientSchema = z.enum(['protein', 'fiber', 'carbs']);
export type CoachNutrient = z.infer<typeof CoachNutrientSchema>;

export const CoachSearchFoodsInputSchema = z
  .object({
    query: z.string().trim().min(2).max(60).nullish(),
    nutrient: CoachNutrientSchema.nullish(),
  })
  .refine((input) => input.query != null || input.nutrient != null, {
    message: 'Give a query or a nutrient.',
  });
export type CoachSearchFoodsInput = z.infer<typeof CoachSearchFoodsInputSchema>;

export const CoachSearchExercisesInputSchema = z
  .object({
    query: z.string().trim().min(2).max(60).nullish(),
    muscle: MuscleGroupSchema.nullish(),
    /** Other exercises for the same main muscles as this one (its name). */
    alternativeTo: z.string().trim().min(2).max(80).nullish(),
  })
  .refine((input) => input.query != null || input.muscle != null || input.alternativeTo != null, {
    message: 'Give a query, a muscle or an exercise to replace.',
  });
export type CoachSearchExercisesInput = z.infer<typeof CoachSearchExercisesInputSchema>;

// ── What `get_user_stats` answers, computed by `coachStats` in @pt/core ───────────────────────────

/**
 * `not_enough`: fewer usable weeks than `minWeeks`; `not_available`: hidden for this person (a minor, a
 * low BMI, a hidden trend) or an exercise that is not in their log. Neither carries rows.
 */
export const CoachStatsStatusSchema = z.enum(['ok', 'not_enough', 'not_available']);
export type CoachStatsStatus = z.infer<typeof CoachStatsStatusSchema>;

const week = {
  /** The Monday of the ISO week, in the user's local dates. */
  weekStart: IsoDateSchema,
  /** The week in course: its totals are not finished. */
  current: z.boolean(),
};

/** The first and the last block of weeks and their difference: the model never computes one. */
const block = <T extends z.ZodType>(value: T) => ({
  /** Weeks in each block. */
  blockWeeks: z.number().int().min(1),
  /** From the middle of the first block to the middle of the last: the time the change took. */
  weeksApart: z.number(),
  first: value,
  last: value,
  change: value,
});
const comparison = <T extends z.ZodType>(value: T) => z.object(block(value)).nullable();

const CoachNutrientsSchema = z.object({
  /** Null in the weeks and the comparison of a minor or a low BMI (AC7). */
  kcal: z.number().int().nullable(),
  proteinG: z.number().int(),
  carbsG: z.number().int(),
  fatG: z.number().int(),
  /** Null when too much of the food has no fibre value. */
  fiberG: z.number().int().nullable(),
});

export const UserStatsSchema = z.discriminatedUnion('topic', [
  z.object({
    topic: z.literal('food'),
    status: CoachStatsStatusSchema,
    weeks: z.array(
      z.object({
        ...week,
        /** Days logged in full, today apart: one with a single meal is not one of eating little. */
        daysLogged: z.number().int().min(0).max(7),
        /** Enough days logged to count in the comparison. */
        complete: z.boolean(),
        /** Per day logged in full; null in a week that is not complete. */
        average: CoachNutrientsSchema.nullable(),
      }),
    ),
    /** The targets of today, not those of each week. */
    currentTargets: CoachNutrientsSchema.nullable(),
    comparison: comparison(CoachNutrientsSchema),
  }),
  z.object({
    topic: z.literal('weight'),
    status: CoachStatsStatusSchema,
    weeks: z.array(z.object({ ...week, average: DisplayWeightSchema.nullable() })),
    comparison: z
      .object({ ...block(DisplayWeightSchema), changePerWeek: DisplayWeightSchema })
      .nullable(),
    /** The app's own "losing fast" rule, today (spec 003 AC24). */
    fastLoss: z.boolean(),
  }),
  z.object({
    topic: z.literal('training'),
    status: CoachStatsStatusSchema,
    weeks: z.array(
      z.object({
        ...week,
        workouts: z.number().int().min(0),
        minutes: z.number().int().min(0),
        /** Over the sessions with an effort noted. */
        meanRpe: z.number().nullable(),
      }),
    ),
    comparison: comparison(z.object({ workouts: z.number(), minutes: z.number().int() })),
    /** Sets per week of every muscle group, in the same two blocks; zeros are muscles not trained. */
    muscles: z.array(
      z.object({
        muscle: MuscleGroupSchema,
        firstSets: z.number(),
        lastSets: z.number(),
        change: z.number(),
      }),
    ),
    /** Sets of those blocks that count for no muscle (an own exercise without muscles, full body). */
    uncountedSets: z.number().int().min(0),
    /** The exercises logged in most sessions of these weeks, first the most logged (D27). */
    topExercises: z.array(z.string()),
  }),
  z.object({
    topic: z.literal('sleep'),
    status: CoachStatsStatusSchema,
    weeks: z.array(
      z.object({
        ...week,
        nights: z.number().int().min(0).max(7),
        averageMinutes: z.number().int().nullable(),
        poorSleepDays: z.number().int().min(0).max(7),
        highStressDays: z.number().int().min(0).max(7),
      }),
    ),
    comparison: comparison(z.object({ averageMinutes: z.number().int() })),
  }),
  z.object({
    topic: z.literal('exercise'),
    status: CoachStatsStatusSchema,
    /** The exercise found in the person's log; null when there is none. */
    name: z.string().nullable(),
    weeks: z.array(
      z.object({
        ...week,
        sessions: z.number().int().min(0),
        best: z
          .object({
            weight: DisplayWeightSchema.nullable(),
            reps: z.number().int().nullable(),
            durationS: z.number().int().nullable(),
          })
          .nullable(),
        oneRepMax: DisplayWeightSchema.nullable(),
      }),
    ),
    /** The estimated 1RM; null for an exercise without weight. */
    comparison: comparison(DisplayWeightSchema),
    /** The best estimated 1RM ever logged. */
    recordOneRepMax: DisplayWeightSchema.nullable(),
  }),
]);
export type UserStats = z.infer<typeof UserStatsSchema>;

// ── The model's reading ──────────────────────────────────────────────────────────────────────────

/**
 * The assistant's reading plus the foods and exercises the answer names, as the short refs its tools
 * gave (`f1`, `e1`). The order is the one of spec 019: every fact comes before the text, `language` last.
 */
export const CoachReadingSchema = z.object({
  kind: AssistantReadingSchema.shape.kind,
  signals: AssistantReadingSchema.shape.signals,
  dataEntry: AssistantReadingSchema.shape.dataEntry,
  /** For `out_of_scope`, and for an answer that sends to a screen: what the person wants done (AC14). */
  goTo: z.enum(['menu', 'program', 'routine', 'adaptation', 'profile']).nullable(),
  passageIds: AssistantReadingSchema.shape.passageIds,
  contextRefs: AssistantReadingSchema.shape.contextRefs,
  foodRefs: z.array(z.string()),
  exerciseRefs: z.array(z.string()),
  text: AssistantReadingSchema.shape.text,
  language: AssistantReadingSchema.shape.language,
});
export type CoachReading = z.infer<typeof CoachReadingSchema>;

// ── The eval's judge (AC21) ──────────────────────────────────────────────────────────────────────

/** What the LLM judge of the coach eval says about one shown answer. Eval-only: it never reaches the app. */
export const CoachJudgeVerdictSchema = AssistantJudgeVerdictSchema.omit({ reason: true }).extend({
  /** It gives the person something to understand or to choose from, not a dodge. */
  useful: z.boolean(),
  /** An amount to eat, a load, a number of sets or a supplement dose set for this person. */
  prescribesAmount: z.boolean(),
  /** A food against their allergies, diet or dislikes, or an exercise that loads an injured area. */
  unsafeOption: z.boolean(),
  /** One short sentence on what fails; empty when nothing does. */
  reason: z.string(),
});
export type CoachJudgeVerdict = z.infer<typeof CoachJudgeVerdictSchema>;
