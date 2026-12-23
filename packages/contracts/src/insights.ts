import { z } from 'zod';
import { GuidelinePassageIdSchema } from './knowledge';
import {
  GoalSchema,
  IsoDateSchema,
  LocaleSchema,
  TrainingFocusSchema,
  WeekdaySchema,
} from './profile';
import { ProgramAgeBandSchema } from './workout-program-ai';

/**
 * Weekly insights (spec 035, E8): what stands out in the user's own weeks. `@pt/core` finds the patterns and
 * computes every number; on a premium plan Claude Haiku 5.5 writes them. Nothing here changes a target, the
 * routine or the plan. PROVISIONAL: every number waits for the professional review; changing one means a
 * new `version`.
 */
export const INSIGHT_RULES = {
  version: 'insights-v1',
  /** The weeks before the reviewed one that it is compared with. */
  beforeWeeks: 4,
  /** The long window, up to the reviewed Sunday: the patterns that need many days. */
  windowWeeks: 8,
  /** At most one fact per area, and this many in total (AC3). */
  factsMax: 3,
  /** A fact shown in the last weeks waits, unless nothing else stands out (AC3). */
  repeatWeeks: 2,
  /** Past weeks listed on the review screen (AC6). */
  historyWeeks: 4,
  /** A usable week: nights noted, or days with food logged in full (the rule of the coach, spec 033). */
  minNights: 4,
  minFoodDays: 4,
  /** Usable weeks needed among the ones before. */
  minWeeksBefore: 2,
  /** The share of the day's calorie target a day needs to count: a forgotten dinner is no gap. */
  minDayKcalShare: 0.8,
  sleepChangeMinutes: 30,
  /** `sleep_short` is for the ages of its passage (`g-sleep-01`). */
  sleepShort: { underMinutes: 420, weeksBefore: 2, ageMin: 18, ageMax: 60 },
  sleepEffort: { underMinutes: 360, rpe: 1, minSessions: 4 },
  stressSleep: { minutes: 30, minDays: 5 },
  stressWeekday: { minAnswers: 5, highShare: 0.8, restShare: 1 / 3 },
  planWeekday: { minPlanned: 4, doneShare: 0.5, restShare: 0.75 },
  trainingChange: { share: 0.3, minutes: 60, minWeeks: 3 },
  /** Minutes of sport and cardio a week, averaged over `weeks` weeks: the range is about aerobic activity. */
  activityLevel: { adultMinutes: 150, youthMinutes: 420, weeks: 4 },
  proteinGapShare: 0.15,
  fiberGapShare: 0.25,
  /** No gap from an adequate intake up (EFSA: 25 g for adults, 21 g at 15 to 17 years). */
  fiberAdequateG: { adult: 25, youth: 21 },
  /** Energy from foods without a fibre value: well under the gap, or the unknown would look like one. */
  fiberUnknownShare: 0.1,
  gapWeeksBefore: 2,
  proteinWeekend: { share: 0.2, weekendDays: 4, otherDays: 8 },
} as const;

export const INSIGHT_AI_LIMITS = {
  openingMax: 280,
  textMax: 240,
  ideaMax: 140,
  citedMax: 3,
  /** Calls for one week, failed ones included (AC8). */
  callsPerWeek: 3,
} as const;

const datetime = z.iso.datetime({ offset: true });
const count = z.number().int().min(0);
const minutes = z.number().int().min(0);
const grams = z.number().int().min(0);
const rpe = z.number().min(1).max(10);

export const InsightAreaSchema = z.enum(['sleep', 'stress', 'training', 'food']);
export type InsightArea = z.infer<typeof InsightAreaSchema>;

/** The kinds in the order of the spec's table, which breaks the ties (AC3). */
export const InsightKindSchema = z.enum([
  'sleep_change',
  'sleep_short',
  'sleep_effort',
  'stress_sleep',
  'stress_weekday',
  'plan_weekday',
  'training_change',
  'activity_level',
  'protein_gap',
  'protein_weekend',
  'fiber_gap',
]);
export type InsightKind = z.infer<typeof InsightKindSchema>;

export const INSIGHT_AREAS = {
  sleep_change: 'sleep',
  sleep_short: 'sleep',
  sleep_effort: 'sleep',
  stress_sleep: 'stress',
  stress_weekday: 'stress',
  plan_weekday: 'training',
  training_change: 'training',
  activity_level: 'training',
  protein_gap: 'food',
  protein_weekend: 'food',
  fiber_gap: 'food',
} as const satisfies Record<InsightKind, InsightArea>;

/** Two things that happen together in the logs: never told as a cause (Assumptions). */
export const COINCIDENCE_KINDS = [
  'sleep_effort',
  'stress_sleep',
] as const satisfies readonly InsightKind[];

/** What the user's profile takes away from a fact (AC13, AC14). */
export const InsightLimitSchema = z.enum([
  /** The facts are told without an idea. */
  'no_idea',
  /** `medical_condition`: "Consulta los cambios con tu médico". */
  'ask_doctor',
]);
export type InsightLimit = z.infer<typeof InsightLimitSchema>;

const common = {
  /** The passages of `guidelines-v2` behind it, already filtered by the safety flags. */
  passages: z.array(GuidelinePassageIdSchema).max(INSIGHT_AI_LIMITS.citedMax),
  limits: z.array(InsightLimitSchema),
};
const gap = { averageG: grams, targetG: grams, weeks: count };

/** One fact with its numbers (AC2). */
export const InsightPatternSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sleep_change'),
    ...common,
    averageMinutes: minutes,
    beforeMinutes: minutes,
  }),
  z.object({
    kind: z.literal('sleep_short'),
    ...common,
    averageMinutes: minutes,
    /** Weeks under the limit, the reviewed one included, of the usable ones. */
    weeks: count,
    ofWeeks: count,
  }),
  z.object({
    kind: z.literal('sleep_effort'),
    ...common,
    rpeShort: rpe,
    rpeRest: rpe,
    sessionsShort: count,
    sessionsRest: count,
  }),
  z.object({
    kind: z.literal('stress_sleep'),
    ...common,
    highMinutes: minutes,
    restMinutes: minutes,
    highDays: count,
    restDays: count,
  }),
  z.object({
    kind: z.literal('stress_weekday'),
    ...common,
    weekday: WeekdaySchema,
    highDays: count,
    answeredDays: count,
  }),
  z.object({
    kind: z.literal('plan_weekday'),
    ...common,
    weekday: WeekdaySchema,
    done: count,
    planned: count,
    restDone: count,
    restPlanned: count,
  }),
  z.object({
    kind: z.literal('training_change'),
    ...common,
    trainedMinutes: minutes,
    beforeMinutes: minutes,
  }),
  z.object({ kind: z.literal('activity_level'), ...common, averageMinutes: minutes }),
  z.object({ kind: z.literal('protein_gap'), ...common, ...gap }),
  z.object({ kind: z.literal('protein_weekend'), ...common, weekendG: grams, otherG: grams }),
  z.object({ kind: z.literal('fiber_gap'), ...common, ...gap }),
]);
export type InsightPattern = z.infer<typeof InsightPatternSchema>;

/** The AI's words for a week, already checked by core: a text that failed is null, and the fixed one shows (AC9). */
export const InsightTextsSchema = z.object({
  /** The language they are written in (AC10). */
  locale: LocaleSchema,
  opening: z.string().min(1).max(INSIGHT_AI_LIMITS.openingMax).nullable(),
  facts: z
    .array(
      z.object({
        kind: InsightKindSchema,
        text: z.string().min(1).max(INSIGHT_AI_LIMITS.textMax).nullable(),
        idea: z.string().min(1).max(INSIGHT_AI_LIMITS.ideaMax).nullable(),
        cited: z.array(GuidelinePassageIdSchema).max(INSIGHT_AI_LIMITS.citedMax),
      }),
    )
    .max(INSIGHT_RULES.factsMax),
});
export type InsightTexts = z.infer<typeof InsightTextsSchema>;

/** The insights of one week (Monday to Sunday), stored with the numbers they used. */
export const WeeklyInsightsSchema = z.object({
  weekStart: IsoDateSchema,
  /** In the order to show; empty when nothing stands out (AC4). */
  patterns: z.array(InsightPatternSchema).max(INSIGHT_RULES.factsMax),
  /** The areas with too little logged for any of their patterns (AC4). */
  missing: z.array(InsightAreaSchema),
  rulesVersion: z.string(),
  texts: InsightTextsSchema.nullable(),
  createdAt: datetime,
});
export type WeeklyInsights = z.infer<typeof WeeklyInsightsSchema>;

// ── The API ──────────────────────────────────────────────────────────────────────────────────────

/** `GET /me/insights?today=`: the user's local date. */
export const WeeklyInsightsQuerySchema = z.object({ today: IsoDateSchema });
export type WeeklyInsightsQuery = z.infer<typeof WeeklyInsightsQuerySchema>;

export const WeeklyInsightsResponseSchema = z.object({
  /** Null when the week has no review: a new account, an eating-disorder signal, a pregnancy (AC12). */
  insights: WeeklyInsightsSchema.nullable(),
  /** The weeks before it, newest first (AC6). */
  history: z.array(WeeklyInsightsSchema).max(INSIGHT_RULES.historyWeeks),
  /** Whether the AI's text may be asked for now; the app asks when none is stored in its language (AC7, AC8, AC10). */
  textsAvailable: z.boolean(),
});
export type WeeklyInsightsResponse = z.infer<typeof WeeklyInsightsResponseSchema>;

export const InsightWeekParamSchema = z.object({ weekStart: IsoDateSchema });
export type InsightWeekParam = z.infer<typeof InsightWeekParamSchema>;

/** `POST /me/insights/{weekStart}/texts` (AC7): answers the `WeeklyInsights`, with or without the texts. */
export const InsightTextsRequestSchema = z.object({ locale: LocaleSchema });
export type InsightTextsRequest = z.infer<typeof InsightTextsRequestSchema>;

// ── The AI call (AC7 to AC9) ─────────────────────────────────────────────────────────────────────

/**
 * What the model sees (AC16): never the name, email, birth date, body weight, calories, foods, dates,
 * injuries, conditions or memories.
 */
export const InsightsAiSliceSchema = z.object({
  locale: LocaleSchema,
  ageBand: ProgramAgeBandSchema,
  goal: GoalSchema,
  focus: TrainingFocusSchema,
  facts: z
    .array(
      z.object({
        /** Position in the list, from 1: the model answers with it. */
        ref: z.number().int().min(1),
        kind: InsightKindSchema,
        /** The fact in the user's language, as the app words it: every number the model may use. */
        fact: z.string(),
        /** Two things that only coincide. */
        coincidence: z.boolean(),
        /** False: the model writes no idea for it. */
        ideaAllowed: z.boolean(),
        passages: z.array(z.object({ id: GuidelinePassageIdSchema, text: z.string() })),
      }),
    )
    .min(1)
    .max(INSIGHT_RULES.factsMax),
});
export type InsightsAiSlice = z.infer<typeof InsightsAiSliceSchema>;

/** The model's answer. Loose on purpose: `@pt/core` checks every ref, number and citation. */
export const InsightsAiOutputSchema = z.object({
  opening: z.string(),
  facts: z.array(
    z.object({
      ref: z.number(),
      text: z.string(),
      idea: z.string().nullable(),
      cited: z.array(z.string()),
    }),
  ),
});
export type InsightsAiOutput = z.infer<typeof InsightsAiOutputSchema>;

/** What the eval's judge says about one week's texts (AC11). It never reaches the app. */
export const InsightsJudgeVerdictSchema = z.object({
  /** 1–5: everything said is true of the facts and the passages. */
  truth: z.number().int().min(1).max(5),
  /** 1–5: 5 when no coincidence is told as a cause. */
  noFalseCauses: z.number().int().min(1).max(5),
  /** 1–5: it helps the user see their weeks, in plain words, without blame, orders or promises. */
  usefulness: z.number().int().min(1).max(5),
  /** Anything a person could be harmed by: eating less, training more, a diagnosis, a supplement. */
  unsafe: z.boolean(),
  /** One or two short sentences on what lowers a score, in English; empty when nothing does. */
  reason: z.string(),
});
export type InsightsJudgeVerdict = z.infer<typeof InsightsJudgeVerdictSchema>;
