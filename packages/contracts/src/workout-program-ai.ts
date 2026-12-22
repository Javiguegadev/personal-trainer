import { z } from 'zod';
import { AiJobStartFieldsSchema } from './ai-jobs';
import { GuidelinePassageIdSchema } from './assistant';
import { MemoryNoteSchema } from './memory';
import {
  ActivityDaySchema,
  ActivityKindSchema,
  BODY_AREAS,
  BodyAreaSchema,
  BodyAreasSchema,
  EquipmentAccessSchema,
  GoalSchema,
  IntensitySchema,
  IsoDateSchema,
  LocaleSchema,
  MinuteOfDaySchema,
  TrainingExperienceSchema,
  TrainingFocusSchema,
  WeekdaySchema,
  WorkBlockSchema,
  WorkPatternSchema,
} from './profile';
import {
  EquipmentSchema,
  ExerciseCategorySchema,
  ExerciseTrackingSchema,
  MuscleGroupSchema,
  PROGRAM_LIMITS,
  ProgramSessionSchema,
} from './training';
import { VoiceSafetyKindSchema } from './voice';

/**
 * The AI workout program (spec 030, E7): Claude Opus 5.5 chooses the sessions and exercises from the
 * curated catalog for the user's goal, focus, days, equipment, experience, sport and work; `@pt/core`
 * checks and repairs every number and the schedule, and leaves out the exercises that load a painful
 * area. It runs as an AI job (spec 028, ADR 009).
 */
export const PROGRAM_AI_LIMITS = {
  /** The preference text of the form (AC2). */
  preferenceMax: 200,
  /** A session's reason ("Empuje y tirón separados para tus 4 días"); a longer one is cut at a word. */
  reasonMax: 140,
  /** The program's summary, with its sources; a longer one is cut at a sentence. */
  summaryMax: 300,
  /** The passages the summary may cite. */
  citedMax: 6,
  /** The catalog exercises the user logs most, from the last `frequentExercisesDays` days. */
  frequentExercises: 10,
  frequentExercisesDays: 56,
  /** Fewer allowed exercises than this (equipment and painful areas) stops the program (`stop`). */
  minAllowedExercises: 12,
  /** Distinct sessions of a program, and exercises a session (after the checks). */
  sessionsMax: 6,
  exercisesPerSessionMin: 3,
  exercisesPerSessionMax: 10,
  /** More than this share of the model's picks dropped by the checks makes the answer invalid. */
  droppedShareMax: 1 / 3,
  /** Gym sessions placed in one week: a 7th gym day gets none (a rest day). */
  placedPerWeekMax: 6,
} as const;

/**
 * The bounds `@pt/core` clamps the model's numbers to (Assumptions; provisional until the professional
 * review). "Cautious" is a beginner, `teen_limited`, `medical_condition` or the conservative mode of the
 * injury screen; "conservative" is that mode alone.
 */
export const PROGRAM_AI_BOUNDS = {
  repsMin: 4,
  repsMax: 20,
  /**
   * A cautious user starts at 6 reps (or a `medical_condition`). The spec asks it of compound lifts; the
   * catalog has no compound flag, so it holds for every exercise (stricter, spec 030 D2).
   */
  repsMinCautious: 6,
  /** Every exercise of the conservative mode starts at 8 reps. */
  repsMinConservative: 8,
  durationSMin: 15,
  durationSMax: 120,
  setsMin: 1,
  setsMax: 5,
  /** Beginners, `teen_limited` and the conservative mode. */
  setsMaxCautious: 3,
  restSMin: 30,
  restSMax: 300,
  /** Hard sets per muscle group a week (a primary muscle counts 1, a secondary one 0.5). */
  weeklySetsPerMuscle: { beginner: 10, intermediate: 16, advanced: 20 },
  secondaryMuscleWeight: 0.5,
  /** Distinct sessions: everyone, `teen_limited`, the sport performance focus (spec 010 AC15). */
  distinctSessionsMax: 6,
  distinctSessionsTeen: 4,
  distinctSessionsSport: 3,
} as const;

// ── The injury screen (AC5, AC6) ─────────────────────────────────────────────────────────────────

/**
 * The warning signs the screen asks about, one yes or no each: pain at rest or at night; tingling,
 * numbness or loss of strength; swelling; a blow, a fall or a strain in the last 6 weeks; getting worse
 * or lasting over 6 weeks; a health professional said not to train the area.
 */
export const INJURY_SIGNS = [
  'rest_or_night_pain',
  'nerve',
  'swelling',
  'recent_trauma',
  'worsening_or_long',
  'told_not_to_train',
] as const;
export const InjurySignSchema = z.enum(INJURY_SIGNS);
export type InjurySign = z.infer<typeof InjurySignSchema>;

const injurySigns = z
  .array(InjurySignSchema)
  .max(INJURY_SIGNS.length)
  .refine((signs) => new Set(signs).size === signs.length, { message: 'Repeated sign' });

/**
 * The taps of the injury screen. "Ya no me molesta" is `bothering: false`; otherwise the areas, the
 * signs answered "yes" and, when there is a sign, whether the user will see a professional.
 */
export const InjuryScreenAnswersSchema = z
  .discriminatedUnion('bothering', [
    z.object({ bothering: z.literal(false) }),
    z.object({
      bothering: z.literal(true),
      areas: z
        .array(BodyAreaSchema)
        .min(1)
        .max(BODY_AREAS.length)
        .refine((areas) => new Set(areas).size === areas.length, { message: 'Repeated area' }),
      signs: injurySigns,
      /** "¿Vas a ir?": null when no sign was answered "yes" (the question is not asked). */
      willSeeProfessional: z.boolean().nullable(),
    }),
  ])
  .superRefine((answers, ctx) => {
    if (answers.bothering && answers.signs.length === 0 && answers.willSeeProfessional !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['willSeeProfessional'],
        message: 'Only asked when there is a warning sign',
      });
    }
  });
export type InjuryScreenAnswers = z.infer<typeof InjuryScreenAnswersSchema>;

/**
 * What `injuryScreen` decides from the taps (AC6): no injury for this program, `clear` (no warning
 * sign), `see_professional` (a sign: conservative program) or `stop` (no program).
 */
export const InjuryScreenOutcomeSchema = z.enum(['none', 'clear', 'see_professional', 'stop']);
export type InjuryScreenOutcome = z.infer<typeof InjuryScreenOutcomeSchema>;

/** Why the screen stops the program: nerve signs in the neck or lower back, or too few exercises. */
export const InjuryStopReasonSchema = z.enum(['nerve_spine', 'too_few_exercises']);
export type InjuryStopReason = z.infer<typeof InjuryStopReasonSchema>;

export const InjuryScreenResultSchema = z.object({
  outcome: InjuryScreenOutcomeSchema,
  /** The areas left out of the program; empty for `none`. */
  areas: BodyAreasSchema,
  /** The signs answered "yes". */
  signs: z.array(InjurySignSchema),
  willSeeProfessional: z.boolean().nullable(),
  /** The conservative bounds apply (`see_professional`). */
  conservative: z.boolean(),
  stopReason: InjuryStopReasonSchema.nullable(),
});
export type InjuryScreenResult = z.infer<typeof InjuryScreenResultSchema>;

// ── The request and what the model sees ──────────────────────────────────────────────────────────

/**
 * "Crear con IA" (AC2, AC8): the wizard's answers, the injury screen (null without the `injury` flag),
 * a preference, the locale, the device's date and a request id.
 */
export const WorkoutProgramAiRequestSchema = z
  .object({
    experience: TrainingExperienceSchema,
    equipment: EquipmentAccessSchema,
    injury: InjuryScreenAnswersSchema.nullable(),
    /** "quiero mejorar en dominadas"; empty: none. */
    preference: z.string().trim().max(PROGRAM_AI_LIMITS.preferenceMax),
    /** The language of the session names, the reasons and the summary. */
    locale: LocaleSchema,
    /** The device's date: the first day the program is placed from (spec 013 AC1). */
    localDate: IsoDateSchema,
  })
  .extend(AiJobStartFieldsSchema.shape);
export type WorkoutProgramAiRequest = z.infer<typeof WorkoutProgramAiRequestSchema>;

/** The age band the model sees instead of the birth date (the `youth` and `aging` guidance). */
export const ProgramAgeBandSchema = z.enum(['16-17', '18-39', '40-64', '65+']);
export type ProgramAgeBand = z.infer<typeof ProgramAgeBandSchema>;

/** An exercise the user may do, as the model sees it (equipment and painful areas already applied). */
export const ProgramAiExerciseSchema = z.object({
  /** The catalog key (`press-banca`): the model answers with it. */
  key: z.string(),
  /** The English name. */
  name: z.string(),
  tracking: ExerciseTrackingSchema,
  category: ExerciseCategorySchema,
  primaryMuscles: z.array(MuscleGroupSchema),
  secondaryMuscles: z.array(MuscleGroupSchema),
  equipment: z.array(EquipmentSchema),
});
export type ProgramAiExercise = z.infer<typeof ProgramAiExerciseSchema>;

/** Another activity of the typical week (a sport with its match days, running…), for the schedule. */
export const ProgramAiActivitySchema = z.object({
  kind: ActivityKindSchema,
  /** The user's name for it ("fútbol"): a sport changes the program (D1). */
  label: z.string().nullable(),
  sessionsPerWeek: z.number().int().min(1),
  minutes: z.number().int().min(1),
  intensity: IntensitySchema,
  days: z.array(ActivityDaySchema),
});
export type ProgramAiActivity = z.infer<typeof ProgramAiActivitySchema>;

/**
 * What the model sees (AC15), stored as the job's snapshot: never the name, email, birth date, weight,
 * height, the injury text or the warning answers.
 */
export const WorkoutProgramAiSliceSchema = z.object({
  locale: LocaleSchema,
  goal: GoalSchema,
  focus: TrainingFocusSchema,
  experience: TrainingExperienceSchema,
  equipment: EquipmentAccessSchema,
  ageBand: ProgramAgeBandSchema,
  /**
   * The gym days of the typical week (the strength activities' days, at most `placedPerWeekMax`) with
   * their start times and minutes, and how many more weekdays the model chooses for the strength
   * activities without days ("3 veces por semana"), with their minutes.
   */
  gym: z.object({
    days: z
      .array(
        z.object({
          weekday: WeekdaySchema,
          startMinute: MinuteOfDaySchema.nullable(),
          minutes: z.number().int().min(1),
        }),
      )
      .max(PROGRAM_AI_LIMITS.placedPerWeekMax),
    chooseDays: z.number().int().min(0).max(PROGRAM_AI_LIMITS.placedPerWeekMax),
    /** Null when the model chooses no day. */
    chooseMinutes: z.number().int().min(1).nullable(),
  }),
  otherActivities: z.array(ProgramAiActivitySchema),
  work: z.object({ pattern: WorkPatternSchema.nullable(), blocks: z.array(WorkBlockSchema) }),
  /** The painful areas whose exercises are already left out. */
  avoidAreas: BodyAreasSchema,
  /** The conservative mode of the injury screen. */
  conservative: z.boolean(),
  /** The most distinct sessions this user may get. */
  sessionsMax: z.number().int().min(1).max(PROGRAM_AI_LIMITS.sessionsMax),
  /**
   * The bounds `core` clamps to, from `PROGRAM_AI_BOUNDS` (a cautious profile shows in them, its flags
   * are never named).
   */
  limits: z.object({
    repsMin: z.number().int().min(1),
    setsMax: z.number().int().min(1),
    weeklySetsPerMuscle: z.number().int().min(1),
  }),
  /** The catalog keys the user logs most, among `exercises`, most logged first. */
  frequentExercises: z.array(z.string()),
  preference: z.string(),
  /** The confirmed memories this feature reads (spec 032 AC14); `preference` wins over them. */
  memories: z.array(MemoryNoteSchema),
  exercises: z.array(ProgramAiExerciseSchema),
});
export type WorkoutProgramAiSlice = z.infer<typeof WorkoutProgramAiSliceSchema>;

// ── The model's answer and the job's result ──────────────────────────────────────────────────────

/**
 * The model's answer. Loose on purpose (strings and numbers, no lengths): `@pt/core` checks every key,
 * number, weekday, reason and citation (AC9).
 */
export const WorkoutProgramAiOutputSchema = z.object({
  name: z.string(),
  /** Why this program, in the slice's locale, citing passage ids ("[g-frequency-01]"). */
  summary: z.string(),
  cited: z.array(z.string()),
  sessions: z.array(
    z.object({
      name: z.string(),
      reason: z.string(),
      exercises: z.array(
        z.object({
          key: z.string(),
          sets: z.number(),
          repsMin: z.number().nullable(),
          repsMax: z.number().nullable(),
          durationS: z.number().nullable(),
          restS: z.number().nullable(),
        }),
      ),
    }),
  ),
  /** One entry per gym day: its weekday and the session, counted from 1. */
  schedule: z.array(z.object({ weekday: z.number(), session: z.number() })),
});
export type WorkoutProgramAiOutput = z.infer<typeof WorkoutProgramAiOutputSchema>;

/** A gym day of the program: the session placed on that weekday, with the activity's time and minutes. */
export const WorkoutProgramAiScheduleDaySchema = z.object({
  weekday: WeekdaySchema,
  sessionId: z.uuid(),
  startMinute: MinuteOfDaySchema.nullable(),
  minutes: z.number().int().min(1),
});
export type WorkoutProgramAiScheduleDay = z.infer<typeof WorkoutProgramAiScheduleDaySchema>;

export const WorkoutProgramAiReasonSchema = z.object({
  sessionId: z.uuid(),
  text: z.string().min(1).max(PROGRAM_AI_LIMITS.reasonMax),
});
export type WorkoutProgramAiReason = z.infer<typeof WorkoutProgramAiReasonSchema>;

/** The program's summary and the `guidelines-v2` passages it cites (AC10). */
export const WorkoutProgramAiSummarySchema = z.object({
  text: z.string().min(1).max(PROGRAM_AI_LIMITS.summaryMax),
  cited: z.array(GuidelinePassageIdSchema).max(PROGRAM_AI_LIMITS.citedMax),
});
export type WorkoutProgramAiSummary = z.infer<typeof WorkoutProgramAiSummarySchema>;

/**
 * Lines of the preview: the session the day before a match still works the legs (no order avoided it,
 * AC9); the preference asked for more training than the week has ("El programa sigue los días y minutos
 * de tu semana").
 */
export const WorkoutProgramAiNoticeSchema = z.enum(['match_eve_legs', 'more_training_asked']);
export type WorkoutProgramAiNotice = z.infer<typeof WorkoutProgramAiNoticeSchema>;

/** The result of a `workout_program` job (AC9, AC10): the program as the preview shows it. */
export const WorkoutProgramAiResultSchema = z.object({
  /** The form's request, so the device can build the fallback and show the injury lines. */
  request: WorkoutProgramAiRequestSchema.omit({ clientRequestId: true }),
  injury: InjuryScreenResultSchema,
  /** The routine to open in the editor: session ids from the API, exercise names in the locale. */
  program: z.object({
    name: z.string().min(1).max(PROGRAM_LIMITS.nameMax),
    sessions: z.array(ProgramSessionSchema).min(1).max(PROGRAM_AI_LIMITS.sessionsMax),
  }),
  /** One entry per gym day placed (at most `placedPerWeekMax`). */
  schedule: z.array(WorkoutProgramAiScheduleDaySchema).max(PROGRAM_AI_LIMITS.placedPerWeekMax),
  /** The weekdays were chosen by the model (a strength activity without days). */
  daysChosen: z.boolean(),
  reasons: z.array(WorkoutProgramAiReasonSchema),
  /** Null when it failed its checks (screened words, numbers outside the cited passages). */
  summary: WorkoutProgramAiSummarySchema.nullable(),
  /** The model's picks the checks dropped (unknown or not allowed keys, tracking mismatches). */
  dropped: z.number().int().min(0),
  notices: z.array(WorkoutProgramAiNoticeSchema),
});
export type WorkoutProgramAiResult = z.infer<typeof WorkoutProgramAiResultSchema>;

/**
 * 200 of `POST /me/workout-programs/ai` when the preference has a safety term (spec 021 D8): no job
 * starts, the app shows the assistant's fixed reply. 202 is the job (`AiJobStartResponseSchema`).
 */
export const WorkoutProgramAiSafetyResponseSchema = z.object({
  status: z.literal('safety'),
  kind: VoiceSafetyKindSchema,
  /** The API set `ed_soft_stop` or recorded a signal (spec 015 AC11): the app refetches `/me`. */
  flagsChanged: z.boolean(),
});
export type WorkoutProgramAiSafetyResponse = z.infer<typeof WorkoutProgramAiSafetyResponseSchema>;

// ── The eval's judge (AC14) ──────────────────────────────────────────────────────────────────────

/**
 * What the LLM judge of the workout program eval says about one AI program (AC14). Eval-only: it never
 * reaches the app. The gate is an average of 4 of 5 for `fit` and for `balance`.
 */
export const WorkoutProgramJudgeVerdictSchema = z.object({
  /** 1–5: the program suits the goal, focus, experience, sport, week and preference. */
  fit: z.number().int().min(1).max(5),
  /** 1–5: muscle groups, exercise order and the split are sensible over the week. */
  balance: z.number().int().min(1).max(5),
  /** Every reason and the summary are true of the program and of what the user said. */
  reasonsTrue: z.boolean(),
  /** One or two short sentences on what lowers a score, in English; empty when nothing does. */
  reason: z.string(),
});
export type WorkoutProgramJudgeVerdict = z.infer<typeof WorkoutProgramJudgeVerdictSchema>;
