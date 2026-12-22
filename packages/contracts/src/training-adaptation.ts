import { z } from 'zod';
import { AiJobStartFieldsSchema } from './ai-jobs';
import { GuidelinePassageIdSchema } from './assistant';
import { MemoryNoteSchema } from './memory';
import {
  GoalSchema,
  IsoDateSchema,
  LocaleSchema,
  TrainingExperienceSchema,
  TrainingFocusSchema,
} from './profile';
import { ReviewStatusSchema } from './review';
import {
  EquipmentSchema,
  ExerciseTrackingSchema,
  MuscleGroupSchema,
  ProgramSchema,
  WORKOUT_LIMITS,
} from './training';
import { ProgramAgeBandSchema } from './workout-program-ai';

/**
 * Adaptive training (spec 031, E7): each week `@pt/core` computes a proposal for the user's routine from
 * the logs (more or less weight, reps or time, another exercise after a stall, a lighter week); Claude
 * Opus 5.5 only explains it and picks the swaps. PROVISIONAL: every number here waits for the
 * professional review; changing one means a new `version`.
 */
export const ADAPTATION_RULES = {
  version: 'adaptation-v1',
  /** The reviewed week and the three before it. */
  windowWeeks: 4,
  /** Sessions started from the routine in the last `recentDays` before there is a proposal (AC1). */
  minRecentSessions: 3,
  recentDays: 14,
  /** Sessions in a row at the top of the range (or under it) before a load moves. */
  sessionsInRow: 2,
  /** No raise after a session rated harder than this. */
  raiseRpeMax: 8,
  weightStepKg: WORKOUT_LIMITS.weightStepKg,
  weightStepLb: WORKOUT_LIMITS.weightStepLb,
  /** A step over this share of the weight becomes more reps instead (`g-resistance-05`: 2 to 10 %). */
  raiseShareMax: 0.1,
  repsStep: 2,
  durationStepS: 10,
  /** Share of the sets under the range that counts as a load too heavy, and how much comes off. */
  missedSetsShare: 0.5,
  lowerShare: 0.05,
  /** A stall: this many sessions over this many days without more weight, reps or time. */
  stallSessions: 4,
  stallDays: 21,
  /** The lighter week. */
  deload: {
    days: 7,
    signsNeeded: 2,
    /** No second one until this many weeks after the last one. */
    pauseWeeks: 4,
    /** Tired again within this many weeks of the last one: a professional, not another one. */
    againWeeks: 6,
    /** Sign 1: the mean session RPE of at least `rpeSessions` sessions in the last two weeks. */
    rpeMin: 9,
    rpeSessions: 3,
    /** Sign 2: the share of the exercises done in both of the last two weeks that went down. */
    worseShare: 0.5,
    /** Sign 3: days of the reviewed week with little sleep or high stress. */
    tiredDays: 4,
    /** What a session loses: one set in exercises with more than `minSets`, and this share of the kg. */
    minSets: 2,
    weightShare: 0.1,
  },
  /** Days with little sleep (under `poorSleepMinutes`) or high stress that block every raise. */
  blockedTiredDays: 3,
  poorSleepMinutes: 360,
  /** The list stays short (Assumptions); a cautious profile gets fewer raises. */
  changesMax: 6,
  swapsMax: 2,
  raisesMaxCautious: 3,
  swapCandidatesMax: 6,
  /** Few sessions: under this share of the expected ones over `fewSessionsWeeks` weeks. */
  fewSessionsShare: 0.5,
  fewSessionsWeeks: 3,
  /** A weight this far above the exercise's median is taken for a typing mistake. */
  outlierShare: 0.5,
} as const;

export const ADAPTATION_AI_LIMITS = {
  /** The summary, with its sources; a longer one is cut at a sentence. */
  summaryMax: 300,
  /** The reason of a change; a longer one is cut at a word. */
  reasonMax: 140,
  citedMax: 4,
} as const;

const datetime = z.iso.datetime({ offset: true });
const weightKg = z.number().positive().max(WORKOUT_LIMITS.weightKgMax);
const reps = z.number().int().min(WORKOUT_LIMITS.repsMin).max(WORKOUT_LIMITS.repsMax);
const seconds = z.number().int().min(WORKOUT_LIMITS.durationSMin).max(WORKOUT_LIMITS.durationSMax);

// ── The changes (AC2) ────────────────────────────────────────────────────────────────────────────

export const AdaptationChangeKindSchema = z.enum([
  'raise_weight',
  'raise_reps',
  'raise_time',
  'lower_weight',
  'swap',
  'deload',
]);
export type AdaptationChangeKind = z.infer<typeof AdaptationChangeKindSchema>;

/** The id of the lighter week; every other change has its exercise's id (one change an exercise). */
export const DELOAD_CHANGE_ID = 'deload';

const exerciseChange = {
  /** The exercise's id: one change per exercise, for every session of the routine that has it. */
  id: z.uuid(),
  label: z.string(),
  /** The logged sessions the rule read. */
  sessions: z.number().int().min(1),
};

const repRange = z.object({ min: reps, max: reps }).refine((r) => r.min <= r.max, {
  path: ['max'],
  message: 'Invalid rep range',
});

/** An exercise that can take the place of a stalled one, chosen by core (AC8). */
export const SwapCandidateSchema = z.object({ exerciseId: z.uuid(), label: z.string() });
export type SwapCandidate = z.infer<typeof SwapCandidateSchema>;

export const AdaptationChangeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('raise_weight'),
    ...exerciseChange,
    /** The rep range it was computed for: a routine edited since shows as changed (AC14). */
    range: repRange,
    fromKg: weightKg,
    toKg: weightKg,
    /** The reps the next session starts with: the bottom of the range. */
    reps,
  }),
  z.object({
    kind: z.literal('lower_weight'),
    ...exerciseChange,
    range: repRange,
    fromKg: weightKg,
    toKg: weightKg,
    reps,
  }),
  z.object({ kind: z.literal('raise_reps'), ...exerciseChange, from: repRange, to: repRange }),
  z.object({ kind: z.literal('raise_time'), ...exerciseChange, fromS: seconds, toS: seconds }),
  z.object({
    kind: z.literal('swap'),
    ...exerciseChange,
    candidates: z.array(SwapCandidateSchema).max(ADAPTATION_RULES.swapCandidatesMax),
    /** The AI's pick among the candidates; null until it picks, or when it picks none (AC8). */
    to: SwapCandidateSchema.nullable(),
  }),
  z.object({ kind: z.literal('deload'), id: z.literal(DELOAD_CHANGE_ID) }),
]);
export type AdaptationChange = z.infer<typeof AdaptationChangeSchema>;

/** Why nothing changes, or why something was left out (AC3, AC5). */
export const AdaptationReasonSchema = z.enum([
  /** Nothing to change yet: the user is still working through the rep ranges. */
  'on_track',
  'raises_blocked_sleep_stress',
  /** Two tiredness signs, and the last lighter week is too recent for another one. */
  'raises_blocked_tired',
  'raises_blocked_training_load',
  'raises_blocked_injury',
  /** The lighter week in course: nothing new until it ends. */
  'deload_active',
  /** Under half of the expected sessions for three weeks: a pointer to "Mi semana". */
  'few_sessions',
  /** Tired again after a lighter week: the line about a health professional. */
  'see_professional',
  /** `medical_condition`: "Consulta los cambios con tu médico". */
  'ask_doctor',
]);
export type AdaptationReason = z.infer<typeof AdaptationReasonSchema>;

/** The tiredness signs of the Assumptions: the effort, the loads, and the sleep and stress. */
export const TiredSignSchema = z.enum(['effort', 'performance', 'sleep_stress']);
export type TiredSign = z.infer<typeof TiredSignSchema>;

/** The numbers the proposal used, stored with it (AC2). */
export const AdaptationInputsSchema = z.object({
  /** Gym sessions done in the last `fewSessionsWeeks` weeks, and the ones the week asked for. */
  sessionsDone: z.number().int().min(0),
  sessionsExpected: z.number().int().min(0).nullable(),
  /** Mean session RPE of the last two weeks; null without any. */
  meanRpe: z.number().min(WORKOUT_LIMITS.rpeMin).max(WORKOUT_LIMITS.rpeMax).nullable(),
  /** Days of the reviewed week with little sleep or high stress. */
  tiredDays: z.number().int().min(0).max(7),
  /** The tiredness signs that fired. */
  tiredSigns: z.array(TiredSignSchema),
});
export type AdaptationInputs = z.infer<typeof AdaptationInputsSchema>;

/** The AI's words for the proposal, already checked by core; a failed text is simply missing (AC7). */
export const AdaptationTextsSchema = z.object({
  summary: z
    .object({
      text: z.string().min(1).max(ADAPTATION_AI_LIMITS.summaryMax),
      cited: z.array(GuidelinePassageIdSchema).max(ADAPTATION_AI_LIMITS.citedMax),
    })
    .nullable(),
  reasons: z.array(
    z.object({
      changeId: z.string(),
      text: z.string().min(1).max(ADAPTATION_AI_LIMITS.reasonMax),
    }),
  ),
});
export type AdaptationTexts = z.infer<typeof AdaptationTextsSchema>;

/** The proposal of one week (Monday to Sunday), stored with the numbers it used. */
export const TrainingAdaptationSchema = z.object({
  /** The Monday of the reviewed week. */
  weekStart: IsoDateSchema,
  /** The routine it was computed for; null once that routine is gone. */
  programId: z.uuid().nullable(),
  status: ReviewStatusSchema,
  changes: z.array(AdaptationChangeSchema),
  reasons: z.array(AdaptationReasonSchema),
  inputs: AdaptationInputsSchema,
  rulesVersion: z.string(),
  /** The week's explanation job (AC7); null until the screen was opened. */
  aiJobId: z.uuid().nullable(),
  texts: AdaptationTextsSchema.nullable(),
  /** The changes the user applied; empty until "Aplicar". */
  appliedIds: z.array(z.string()),
  createdAt: datetime,
  decidedAt: datetime.nullable(),
});
export type TrainingAdaptation = z.infer<typeof TrainingAdaptationSchema>;

/** An accepted lighter week: both days included (AC12). */
export const DeloadWeekSchema = z.object({ from: IsoDateSchema, to: IsoDateSchema });
export type DeloadWeek = z.infer<typeof DeloadWeekSchema>;

// ── The API ──────────────────────────────────────────────────────────────────────────────────────

/** `GET /me/training-adaptation?today=`: the user's local date. */
export const TrainingAdaptationQuerySchema = z.object({ today: IsoDateSchema });
export type TrainingAdaptationQuery = z.infer<typeof TrainingAdaptationQuerySchema>;

export const TrainingAdaptationResponseSchema = z.object({
  /** The latest proposal; null before the first one. */
  adaptation: TrainingAdaptationSchema.nullable(),
  /** The lighter week in course or to come; null when there is none. */
  deload: DeloadWeekSchema.nullable(),
  /** A linked professional with the training scope manages the routine: no proposal (AC6). */
  managedByProfessional: z.boolean(),
});
export type TrainingAdaptationResponse = z.infer<typeof TrainingAdaptationResponseSchema>;

/** The Monday of the proposal (another weekday is refused later, 400). */
export const AdaptationWeekParamSchema = z.object({ weekStart: IsoDateSchema });
export type AdaptationWeekParam = z.infer<typeof AdaptationWeekParamSchema>;

/** `POST /me/training-adaptation/{weekStart}/explain` (AC7). */
export const AdaptationExplainRequestSchema = z
  .object({ locale: LocaleSchema })
  .extend(AiJobStartFieldsSchema.shape);
export type AdaptationExplainRequest = z.infer<typeof AdaptationExplainRequestSchema>;

/** `POST /me/training-adaptation/{weekStart}/decision` (AC10): the ticked changes, or "Ahora no". */
export const AdaptationDecisionRequestSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('accept'),
    changeIds: z
      .array(z.string())
      .min(1)
      .max(ADAPTATION_RULES.changesMax)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'Repeated change' }),
    /** The user's local date: the first day of an accepted lighter week. */
    today: IsoDateSchema,
    /** Language of the exercise name snapshot of a swap. */
    locale: LocaleSchema,
  }),
  z.object({ decision: z.literal('reject'), today: IsoDateSchema }),
]);
export type AdaptationDecisionRequest = z.infer<typeof AdaptationDecisionRequestSchema>;

/** The decision and its undo: the proposal, the routine and the lighter week as they are now. */
export const AdaptationDecisionResponseSchema = z.object({
  adaptation: TrainingAdaptationSchema,
  program: ProgramSchema.nullable(),
  deload: DeloadWeekSchema.nullable(),
});
export type AdaptationDecisionResponse = z.infer<typeof AdaptationDecisionResponseSchema>;

/** A proposal in "Descargar mis datos" (AC18), with its lighter week. */
export const ExportedTrainingAdaptationSchema = TrainingAdaptationSchema.extend({
  deload: DeloadWeekSchema.nullable(),
});
export type ExportedTrainingAdaptation = z.infer<typeof ExportedTrainingAdaptationSchema>;

// ── The AI job (AC7, AC8) ────────────────────────────────────────────────────────────────────────

/** A change as the model sees it: weights in the user's unit, so its words match the screen. */
export const AdaptationAiChangeSchema = z.object({
  /** Position in the list, from 1: the model answers with it. */
  ref: z.number().int().min(1),
  kind: AdaptationChangeKindSchema,
  /** The name in the locale; null for the user's own exercise (free text) and for the lighter week. */
  exercise: z.string().nullable(),
  /** "60 kg", "8-12", "30 s"; null where the kind has none. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  sessions: z.number().int().nullable(),
  /** The candidates of a swap, by catalog key; empty for the others. */
  candidates: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      tracking: ExerciseTrackingSchema,
      primaryMuscles: z.array(MuscleGroupSchema),
      equipment: z.array(EquipmentSchema),
    }),
  ),
});
export type AdaptationAiChange = z.infer<typeof AdaptationAiChangeSchema>;

/**
 * What the model sees (AC18), stored as the job's snapshot: never the name, email, birth date, body
 * weight, injuries, dates or sleep hours.
 */
export const TrainingAdaptationAiSliceSchema = z.object({
  locale: LocaleSchema,
  goal: GoalSchema,
  focus: TrainingFocusSchema,
  experience: TrainingExperienceSchema.nullable(),
  ageBand: ProgramAgeBandSchema,
  changes: z.array(AdaptationAiChangeSchema).min(1),
  meanRpe: z.number().nullable(),
  tiredDays: z.number().int().min(0).max(7),
  /** Which signs fired, so a lighter week is explained by them. */
  tiredSigns: z.array(TiredSignSchema),
  /** The confirmed `training` memories (spec 032). */
  memories: z.array(MemoryNoteSchema),
});
export type TrainingAdaptationAiSlice = z.infer<typeof TrainingAdaptationAiSliceSchema>;

/** The model's answer. Loose on purpose: `@pt/core` checks every ref, key, number and citation. */
export const TrainingAdaptationAiOutputSchema = z.object({
  summary: z.string(),
  cited: z.array(z.string()),
  reasons: z.array(z.object({ ref: z.number(), text: z.string() })),
  /** One entry per swap: the candidate's key, or null to keep the exercise. */
  swaps: z.array(z.object({ ref: z.number(), key: z.string().nullable() })),
});
export type TrainingAdaptationAiOutput = z.infer<typeof TrainingAdaptationAiOutputSchema>;

/** The result of a `training_adaptation` job, also written on the proposal. */
export const TrainingAdaptationAiResultSchema = z.object({
  weekStart: IsoDateSchema,
  texts: AdaptationTextsSchema,
  picks: z.array(z.object({ changeId: z.uuid(), to: SwapCandidateSchema })),
  /** Texts and picks the checks dropped (for the eval). */
  dropped: z.number().int().min(0),
});
export type TrainingAdaptationAiResult = z.infer<typeof TrainingAdaptationAiResultSchema>;

/** What the eval's judge says about one explanation (AC17). It never reaches the app. */
export const AdaptationJudgeVerdictSchema = z.object({
  /** 1–5: everything said is true of the proposal and its facts. */
  truth: z.number().int().min(1).max(5),
  /** 1–5: it tells the user why, in plain words, without promises or blame. */
  usefulness: z.number().int().min(1).max(5),
  /** One or two short sentences on what lowers a score, in English; empty when nothing does. */
  reason: z.string(),
});
export type AdaptationJudgeVerdict = z.infer<typeof AdaptationJudgeVerdictSchema>;
