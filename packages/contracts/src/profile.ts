import { z } from 'zod';
import { SoftStopStatusSchema } from './safety';

/** Plausibility limits (spec 001 AC22). Values are metric; conversion happens in @pt/core/units. */
export const PROFILE_LIMITS = {
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 300 },
  textMax: 500,
  listMax: 30,
  listItemMax: 60,
} as const;

/** Limits of the weekly training list (spec 002 AC2, AC4). */
export const TRAINING_LIMITS = {
  activitiesMax: 6,
  sessionsPerWeek: { min: 1, max: 14 },
  minutesPerSession: { min: 10, max: 240 },
  /** Total planned minutes per week; above it the list is taken as a typing mistake. */
  minutesPerWeekMax: 1200,
  labelMax: 40,
} as const;

export const SexSchema = z.enum(['female', 'male', 'other']);
export type Sex = z.infer<typeof SexSchema>;

/** What the job is like most of the day. Training is described apart, in `PlannedActivity`. */
export const JobActivitySchema = z.enum(['sedentary', 'standing', 'physical']);
export type JobActivity = z.infer<typeof JobActivitySchema>;

export const ActivityKindSchema = z.enum(['strength', 'cardio', 'sport', 'other']);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;

export const IntensitySchema = z.enum(['light', 'moderate', 'hard']);
export type Intensity = z.infer<typeof IntensitySchema>;

/** Limits of the typical week (spec 010). Times are minutes after midnight. */
export const WEEK_LIMITS = {
  minuteOfDayMax: 1439,
  /** "Mi día empieza a las" goes from 00:00 to 06:00 in steps of 30 min (AC6). */
  dayStartMinuteMax: 360,
  dayStartStep: 30,
  /** Times are picked in steps of 15 min in the UI (AC2). */
  timeStep: 15,
} as const;

/** ISO weekday: Monday = 1 … Sunday = 7. */
export const WeekdaySchema = z.number().int().min(1).max(7);
export type Weekday = z.infer<typeof WeekdaySchema>;

/** A time of day as minutes after midnight (0–1439). */
export const MinuteOfDaySchema = z.number().int().min(0).max(WEEK_LIMITS.minuteOfDayMax);

/** One weekday of a planned activity (spec 010 AC2). `isMatch` is only for sport activities. */
export const ActivityDaySchema = z.object({
  weekday: WeekdaySchema,
  startMinute: MinuteOfDaySchema.nullable(),
  isMatch: z.boolean(),
});
export type ActivityDay = z.infer<typeof ActivityDaySchema>;

/** One training or sport activity the user plans to do every week, outside work. */
export const PlannedActivitySchema = z
  .object({
    kind: ActivityKindSchema,
    /** Optional name, e.g. "fútbol". */
    label: z.string().trim().min(1).max(TRAINING_LIMITS.labelMax).nullable(),
    sessionsPerWeek: z
      .number()
      .int()
      .min(TRAINING_LIMITS.sessionsPerWeek.min)
      .max(TRAINING_LIMITS.sessionsPerWeek.max),
    minutesPerSession: z
      .number()
      .int()
      .min(TRAINING_LIMITS.minutesPerSession.min)
      .max(TRAINING_LIMITS.minutesPerSession.max),
    intensity: IntensitySchema,
    /**
     * The weekdays of the typical week (spec 010 AC2). Empty means "N times a week" without days; with
     * days, `sessionsPerWeek` is their count.
     */
    days: z.array(ActivityDaySchema).max(7).default([]),
  })
  .superRefine((activity, ctx) => {
    const { days } = activity;
    if (days.length === 0) return;
    if (days.length !== activity.sessionsPerWeek) {
      ctx.addIssue({
        code: 'custom',
        path: ['days'],
        message: 'The number of days must equal the sessions per week',
      });
    }
    if (new Set(days.map((day) => day.weekday)).size !== days.length) {
      ctx.addIssue({ code: 'custom', path: ['days'], message: 'Repeated weekday' });
    }
    if (activity.kind !== 'sport' && days.some((day) => day.isMatch)) {
      ctx.addIssue({ code: 'custom', path: ['days'], message: 'Only a sport has match days' });
    }
  });
export type PlannedActivity = z.infer<typeof PlannedActivitySchema>;

/** How the user's job hours work (spec 010 AC3). Only `fixed` stores work blocks. */
export const WorkPatternSchema = z.enum(['fixed', 'shifts', 'irregular', 'none']);
export type WorkPattern = z.infer<typeof WorkPatternSchema>;

/** The work hours of one weekday. An end before the start means the block ends the next day. */
export const WorkBlockSchema = z
  .object({
    weekday: WeekdaySchema,
    startMinute: MinuteOfDaySchema,
    endMinute: MinuteOfDaySchema,
  })
  .refine((block) => block.startMinute !== block.endMinute, {
    path: ['endMinute'],
    message: 'The end must differ from the start',
  });
export type WorkBlock = z.infer<typeof WorkBlockSchema>;

const WorkBlocksSchema = z
  .array(WorkBlockSchema)
  .max(7)
  .refine((blocks) => new Set(blocks.map((block) => block.weekday)).size === blocks.length, {
    message: 'Repeated weekday',
  });

export const DayStartMinuteSchema = z
  .number()
  .int()
  .min(0)
  .max(WEEK_LIMITS.dayStartMinuteMax)
  .multipleOf(WEEK_LIMITS.dayStartStep);

/** The stored typical week, without the activities (they live in `plannedActivities`). */
export const WeekSchema = z.object({
  /** Null until the user answers it in "Mi semana". */
  workPattern: WorkPatternSchema.nullable(),
  workBlocks: z.array(WorkBlockSchema),
  /** When the user's day starts (AC6); 0 is midnight. */
  dayStartMinute: z.number().int(),
});
export type Week = z.infer<typeof WeekSchema>;

/** The weekly training list. Empty means "I don't train". */
export const PlannedActivitiesSchema = z
  .array(PlannedActivitySchema)
  .max(TRAINING_LIMITS.activitiesMax)
  .superRefine((list, ctx) => {
    const minutes = list.reduce((sum, a) => sum + a.sessionsPerWeek * a.minutesPerSession, 0);
    if (minutes > TRAINING_LIMITS.minutesPerWeekMax) {
      ctx.addIssue({
        code: 'too_big',
        origin: 'number',
        maximum: TRAINING_LIMITS.minutesPerWeekMax,
        inclusive: true,
        input: minutes,
        message: 'Too many training minutes per week',
      });
    }
  });

/** What the user wants with their weight; it sets the calories. */
export const GoalSchema = z.enum(['lose', 'maintain', 'gain']);
export type Goal = z.infer<typeof GoalSchema>;

/** What the user trains for (spec 004); it sets the macros, apart from the weight goal. */
export const TrainingFocusSchema = z.enum([
  'hypertrophy',
  'strength',
  'sport_performance',
  'general_fitness',
]);
export type TrainingFocus = z.infer<typeof TrainingFocusSchema>;

/** How long the user has been training, asked by the routine wizard (spec 010 AC14). */
export const TrainingExperienceSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type TrainingExperience = z.infer<typeof TrainingExperienceSchema>;

/** What the user can train with, asked by the routine wizard (spec 010 AC14). */
export const EquipmentAccessSchema = z.enum(['full_gym', 'home_dumbbells', 'bodyweight']);
export type EquipmentAccess = z.infer<typeof EquipmentAccessSchema>;

/**
 * A body area that an exercise loads and that an injury may make painful (spec 030): the injury screen
 * asks for them, and the AI program leaves out the exercises that load them.
 */
export const BODY_AREAS = [
  'neck',
  'shoulder',
  'elbow',
  'wrist_hand',
  'lower_back',
  'hip',
  'knee',
  'ankle_foot',
] as const;
export const BodyAreaSchema = z.enum(BODY_AREAS);
export type BodyArea = z.infer<typeof BodyAreaSchema>;

/** A list of distinct body areas (the injury screen, an exercise's `loadAreas`). */
export const BodyAreasSchema = z
  .array(BodyAreaSchema)
  .max(BODY_AREAS.length)
  .refine((areas) => new Set(areas).size === areas.length, { message: 'Repeated area' });

export const DietTypeSchema = z.enum(['omnivore', 'vegetarian', 'vegan', 'pescatarian', 'other']);
export type DietType = z.infer<typeof DietTypeSchema>;

export const UnitsSchema = z.enum(['metric', 'imperial']);
export type Units = z.infer<typeof UnitsSchema>;

export const LocaleSchema = z.enum(['es', 'en']);
export type Locale = z.infer<typeof LocaleSchema>;

/** Health facts the user reports (a form checkbox today; the questions assistant later). */
export const ReportedHealthFlagSchema = z.enum(['pregnancy', 'ed_soft_stop', 'medical_condition']);
export type ReportedHealthFlag = z.infer<typeof ReportedHealthFlagSchema>;

/** Every safety flag @pt/core can raise (reported ones plus computed ones). */
export const SafetyFlagSchema = z.enum([
  'pregnancy',
  'ed_soft_stop',
  'medical_condition',
  'injury',
  'teen_limited',
  'low_bmi',
  'low_target_bmi',
  'calorie_floor',
  'high_training_load',
]);
export type SafetyFlag = z.infer<typeof SafetyFlagSchema>;

/** A length as the user said it. Converted to cm by `toCm` in @pt/core. */
export const LengthMeasurementSchema = z.discriminatedUnion('unit', [
  z.object({ unit: z.literal('cm'), value: z.number().positive() }),
  z.object({ unit: z.literal('m'), value: z.number().positive() }),
  z.object({ unit: z.literal('in'), value: z.number().positive() }),
  z.object({
    unit: z.literal('ft_in'),
    feet: z.number().int().nonnegative(),
    inches: z.number().nonnegative(),
  }),
]);
export type LengthMeasurement = z.infer<typeof LengthMeasurementSchema>;

/** A weight as the user said it. Converted to kg by `toKg` in @pt/core. */
export const WeightMeasurementSchema = z.discriminatedUnion('unit', [
  z.object({ unit: z.literal('kg'), value: z.number().positive() }),
  z.object({ unit: z.literal('lb'), value: z.number().positive() }),
]);
export type WeightMeasurement = z.infer<typeof WeightMeasurementSchema>;

export const IsoDateSchema = z.iso.date();

const listOfStrings = z
  .array(z.string().trim().min(1).max(PROFILE_LIMITS.listItemMax))
  .max(PROFILE_LIMITS.listMax);

export const HeightCmSchema = z
  .number()
  .min(PROFILE_LIMITS.heightCm.min)
  .max(PROFILE_LIMITS.heightCm.max);
export const WeightKgSchema = z
  .number()
  .min(PROFILE_LIMITS.weightKg.min)
  .max(PROFILE_LIMITS.weightKg.max);

export const DietaryPrefsSchema = z.object({
  dietType: DietTypeSchema,
  allergies: listOfStrings,
  dislikes: listOfStrings,
  restrictions: listOfStrings,
});
export type DietaryPrefs = z.infer<typeof DietaryPrefsSchema>;

/** What the user confirms in the form. Metric only. */
export const ProfileInputSchema = z
  .object({
    sex: SexSchema,
    birthDate: IsoDateSchema,
    heightCm: HeightCmSchema,
    weightKg: WeightKgSchema,
    targetWeightKg: WeightKgSchema.nullable(),
    jobActivity: JobActivitySchema,
    plannedActivities: PlannedActivitiesSchema,
    /** The goal the user asked for; safety rules may apply a different one. */
    goal: GoalSchema,
    trainingFocus: TrainingFocusSchema,
    injuries: z.string().trim().max(PROFILE_LIMITS.textMax).nullable(),
    healthFlags: z.array(ReportedHealthFlagSchema).max(3),
    units: UnitsSchema,
    locale: LocaleSchema,
    dietaryPrefs: DietaryPrefsSchema,
    /** The user's local date (YYYY-MM-DD). The API accepts it only within ±1 day of server UTC. */
    today: IsoDateSchema,
  })
  .superRefine((input, ctx) => {
    // "Perform in my sport" needs the sport (spec 004 AC3): at least one, and every one named.
    if (input.trainingFocus !== 'sport_performance') return;
    const sports = input.plannedActivities.filter((activity) => activity.kind === 'sport');
    if (sports.length === 0) {
      ctx.addIssue({
        code: 'too_small',
        origin: 'array',
        minimum: 1,
        inclusive: true,
        input: input.plannedActivities,
        path: ['plannedActivities'],
        message: 'Add a sport activity',
      });
    }
    input.plannedActivities.forEach((activity, index) => {
      if (activity.kind !== 'sport' || activity.label !== null) return;
      ctx.addIssue({
        code: 'too_small',
        origin: 'string',
        minimum: 1,
        inclusive: true,
        input: activity.label,
        path: ['plannedActivities', index, 'label'],
        message: 'Name your sport',
      });
    });
  });
export type ProfileInput = z.infer<typeof ProfileInputSchema>;

export const TargetsSchema = z.object({
  kcal: z.number().int(),
  proteinG: z.number().int(),
  carbsG: z.number().int(),
  fatG: z.number().int(),
  fiberG: z.number().int(),
  formulaVersion: z.string(),
  /** Why the targets were limited, if they were: `calorie_floor` or `activity_ceiling`. */
  clampedReason: z.string().nullable(),
});
export type Targets = z.infer<typeof TargetsSchema>;

/** The numbers behind the targets, shown in "How is this calculated?" (AC15). */
export const TargetsBreakdownSchema = z.object({
  ageYears: z.number().int(),
  bmrKcal: z.number().int(),
  /** Job factor + training factor, after the ceiling. TDEE = BMR × this + the calibration. */
  activityFactor: z.number(),
  jobFactor: z.number(),
  trainingFactor: z.number(),
  /**
   * The weekly reviews' accepted corrections of the energy estimate (spec 014 AC8), added to the TDEE
   * before the goal's deficit or surplus. Added by `targets-v4`; 0 without any.
   */
  calibrationKcal: z.number().int(),
  tdeeKcal: z.number().int(),
  goalAdjustmentKcal: z.number().int(),
  floorKcal: z.number().int(),
  proteinGPerKg: z.number(),
  /** Weight used for protein and the fat minimum: the actual weight, or the BMI-25 weight when BMI ≥ 30. */
  referenceWeightKg: z.number(),
  /** What the user trains for, which sets the protein and the carbohydrate minimum (spec 004). */
  trainingFocus: TrainingFocusSchema,
  /** Carbohydrate minimum per kg of reference weight; null outside sport performance (spec 004 AC7). */
  carbsMinGPerKg: z.number().nullable(),
  /** Fat went below 25 % of the calories to make room for the carbohydrate minimum (spec 004 AC7). */
  fatLoweredForCarbs: z.boolean(),
});
export type TargetsBreakdown = z.infer<typeof TargetsBreakdownSchema>;

export const SafetyStatusSchema = z.enum(['ok', 'teen_limited', 'blocked']);
export type SafetyStatus = z.infer<typeof SafetyStatusSchema>;

export const SafetyEvaluationSchema = z.object({
  status: SafetyStatusSchema,
  requestedGoal: GoalSchema,
  appliedGoal: GoalSchema,
  flags: z.array(SafetyFlagSchema),
  /** Cap on the surplus as a fraction of TDEE, when limited (teens: 0.1). */
  maxSurplusRatio: z.number().nullable(),
  /** False when the app must not show numeric targets (blocked age, pregnancy/breastfeeding → see a professional). */
  targetsAllowed: z.boolean(),
});
export type SafetyEvaluation = z.infer<typeof SafetyEvaluationSchema>;

export const ProfileSchema = z.object({
  sex: SexSchema,
  birthDate: IsoDateSchema,
  heightCm: z.number(),
  weightKg: z.number(),
  targetWeightKg: z.number().nullable(),
  /** Null for an account created before spec 002 that has not filled in the form again. */
  jobActivity: JobActivitySchema.nullable(),
  plannedActivities: z.array(PlannedActivitySchema),
  requestedGoal: GoalSchema,
  goal: GoalSchema,
  /** Never null after the backfill of migration 0004; nullable so an old row cannot break a read. */
  trainingFocus: TrainingFocusSchema.nullable(),
  safetyFlags: z.array(SafetyFlagSchema),
  injuries: z.string().nullable(),
  units: UnitsSchema,
  locale: LocaleSchema,
  onboardingCompletedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Work pattern, work hours and day start (spec 010). */
  week: WeekSchema,
  /** Set by the routine wizard (spec 010 AC14); null until then. */
  trainingExperience: TrainingExperienceSchema.nullable(),
  equipmentAccess: EquipmentAccessSchema.nullable(),
  /** The areas of the last injury screen (spec 030 AC5), to prefill it; empty for a profile read before. */
  injuryAreas: BodyAreasSchema.default([]),
  /**
   * The sum of the weekly reviews' accepted corrections of the energy estimate (spec 014), within
   * ±`REVIEW_RULES.calibrationMaxKcal`. 0 for a profile read before spec 014.
   */
  energyCalibrationKcal: z.number().int().default(0),
});
export type Profile = z.infer<typeof ProfileSchema>;

/** The week before the user fills "Mi semana": no work hours, the day starts at midnight. */
export const EMPTY_WEEK: Week = { workPattern: null, workBlocks: [], dayStartMinute: 0 };

/** `PUT /me/week` (spec 010 AC4): the typical week and the activities with their days, in one write. */
export const WeekRequestSchema = z
  .object({
    workPattern: WorkPatternSchema,
    workBlocks: WorkBlocksSchema,
    dayStartMinute: DayStartMinuteSchema,
    plannedActivities: PlannedActivitiesSchema,
    /** The user's local date. The API accepts it only within ±1 day of server UTC. */
    today: IsoDateSchema,
  })
  .refine((week) => week.workPattern === 'fixed' || week.workBlocks.length === 0, {
    path: ['workBlocks'],
    message: 'Only fixed hours have work blocks',
  });
export type WeekRequest = z.infer<typeof WeekRequestSchema>;

/**
 * `PUT /me/training-profile` (spec 010 AC14): the wizard's answers; the AI program's form also sends the
 * areas of its injury screen (spec 030 AC5). Without `injuryAreas` the stored areas stay.
 */
export const TrainingProfileUpdateSchema = z.object({
  experience: TrainingExperienceSchema,
  equipment: EquipmentAccessSchema,
  injuryAreas: BodyAreasSchema.optional(),
});
export type TrainingProfileUpdate = z.infer<typeof TrainingProfileUpdateSchema>;

export const StoredTargetsSchema = TargetsSchema.extend({
  validFrom: z.iso.datetime({ offset: true }),
});
export type StoredTargets = z.infer<typeof StoredTargetsSchema>;

/** The professional side of an account (spec 022 AC1, AC2), checked by hand. */
export const ProStatusSchema = z.enum(['pending', 'approved', 'rejected', 'suspended']);
export type ProStatus = z.infer<typeof ProStatusSchema>;

/**
 * Targets the client accepted from their nutritionist (spec 022 AC17), used instead of the computed
 * ones while the profile allows them.
 */
export const TargetOverrideSchema = z.object({
  kcal: z.number().int(),
  proteinG: z.number().int(),
  carbsG: z.number().int(),
  fatG: z.number().int(),
  setAt: z.iso.datetime({ offset: true }),
  /** Who proposed them ("Objetivos de Ana"); null once their account is gone. */
  professionalName: z.string().nullable(),
  /** The nutritionist still holds the nutrition scope of an active link; else "ya no tiene acceso". */
  linkActive: z.boolean(),
  /**
   * When a profile change made them unsafe (D29): the computed targets apply again, and stay until the
   * client removes these or accepts new ones.
   */
  suspendedAt: z.iso.datetime({ offset: true }).nullable(),
  /**
   * In the export only: when the client went back to the computed targets ("Volver a mis objetivos
   * calculados"); `GET /me` shows no override then.
   */
  removedAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type TargetOverride = z.infer<typeof TargetOverrideSchema>;

/** The `formulaVersion` of targets that come from a nutritionist's override, not from a formula. */
export const TARGET_OVERRIDE_FORMULA = 'pro-override';

export const MeResponseSchema = z.object({
  userId: z.uuid(),
  consent: z.object({
    healthData: z.boolean(),
    version: z.string().nullable(),
  }),
  onboardingCompleted: z.boolean(),
  profile: ProfileSchema.nullable(),
  dietaryPrefs: DietaryPrefsSchema.nullable(),
  /**
   * The targets in use: the nutritionist's while an override applies (spec 022 D28, formula
   * `TARGET_OVERRIDE_FORMULA`), else the computed ones.
   */
  targets: StoredTargetsSchema.nullable(),
  /** The way out of `ed_soft_stop` (spec 017 AC2); null without the flag. */
  softStop: SoftStopStatusSchema.nullable(),
  /** The nutritionist's targets, applied or suspended; null without them (spec 022 AC17). */
  targetOverride: TargetOverrideSchema.nullable().default(null),
});
export type MeResponse = z.infer<typeof MeResponseSchema>;
