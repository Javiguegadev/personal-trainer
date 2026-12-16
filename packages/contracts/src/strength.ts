import { z } from 'zod';
import { IsoDateSchema, LocaleSchema } from './profile';

/**
 * Records celebrated, a percentile among users and strength leagues (spec 024). Every weight is in kg;
 * a ratio is the estimated 1RM divided by the body weight (no unit); a percentile is in whole percent.
 */
export const STRENGTH_LIMITS = {
  /** The best estimated 1RM counts the sets of the last 365 days (AC6). */
  windowDays: 365,
  /** The body weight: the weight log entry closest to the best set's date within ±30 days (AC6). */
  bodyWeightWindowDays: 30,
  /** The ranking reads sets of 1–10 reps: Epley's error grows above 10 (LeSuer 1997). */
  rankingRepsMin: 1,
  rankingRepsMax: 10,
  /** A user counts in a lift's cohort from 2 sessions of it (AC8). */
  minSessions: 2,
  /** Users of the app 18 or older only (AC8). */
  minAge: 18,
  /** A cohort below 50 users is never used nor returned (AC7, AC14). */
  cohortMin: 50,
  /**
   * A cohort's table (AC14, decision D9): every 5th percentile from the 5th to the 95th, values to
   * 0.01, so no two points fall between the same two users' values; the 1st and the 99th only from
   * 1,000 users (the extremes would be one person's value).
   */
  cohortStep: 5,
  cutLowPercentile: 5,
  cutHighPercentile: 95,
  fullTableFrom: 1000,
  /** A recomputed cohort is published again only when n changed by this many users (D9). */
  republishMinChange: 10,
  /** The blend: the app's weight is n / (n + 500) from 50 users (Assumptions). */
  blendConstant: 500,
  /** A ratio above 1.5 × the highest point of the reference (or of the app) is a typo (AC8). */
  plausibilityFactor: 1.5,
  /** A cohort older than this is recomputed on the first read (Assumptions). */
  cohortMaxAgeHours: 24,
  /** "Tu liga" is the league of the mean percentile of the best three lifts (AC11). */
  overallLifts: 3,
  /** A derived lift's ratio to its anchor (AC7b). */
  derivedRatioMin: 0.05,
  derivedRatioMax: 2.5,
} as const;

/** The six leagues, lowest first (AC11). */
export const LeagueSchema = z.enum(['bronze', 'silver', 'gold', 'platinum', 'diamond', 'elite']);
export type League = z.infer<typeof LeagueSchema>;
export const LEAGUES = LeagueSchema.options;

/** The lowest percentile of each league: Bronce < 20, Plata 20–39 … Élite ≥ 95 (Assumptions). */
export const LEAGUE_FLOORS = {
  bronze: 0,
  silver: 20,
  gold: 40,
  platinum: 60,
  diamond: 80,
  elite: 95,
} as const satisfies Record<League, number>;

/** Men and women are compared separately; a user with sex `other` chooses the group (decision D5). */
export const StrengthGroupSchema = z.enum(['female', 'male']);
export type StrengthGroup = z.infer<typeof StrengthGroupSchema>;

/** The age bands of the general-population norms (ACSM / Cooper Institute); 18–19 take 20–29's. */
export const AgeBandSchema = z.enum(['18-29', '30-39', '40-49', '50-59', '60+']);
export type AgeBand = z.infer<typeof AgeBandSchema>;
export const AGE_BANDS = AgeBandSchema.options;

const percentKey = z.string().regex(/^[1-9]\d?$/);

/**
 * The ratio at each percentile point (`{ "10": 0.55, …, "90": 1.3 }`): any set of points, at least
 * two, the ratio never falling as the percentile rises.
 */
export const QuantilesSchema = z
  .record(percentKey, z.number().positive())
  .refine((q) => Object.keys(q).length >= 2, { message: 'at_least_two_points' })
  .refine(
    (q) => {
      const ratios = Object.entries(q)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, ratio]) => ratio);
      return ratios.every((ratio, i) => i === 0 || ratio >= ratios[i - 1]!);
    },
    { message: 'not_monotonic' },
  );
export type Quantiles = z.infer<typeof QuantilesSchema>;

/** One reference row (`strength_references`): a lift, a group and an age band (AC7, AC7b). */
export const StrengthReferenceSchema = z.object({
  exerciseId: z.uuid(),
  sex: StrengthGroupSchema,
  ageBand: AgeBandSchema,
  quantiles: QuantilesSchema,
  /** A derived lift: its anchor and its ratio to it; null for an anchor. */
  anchorExerciseId: z.uuid().nullable(),
  ratio: z
    .number()
    .min(STRENGTH_LIMITS.derivedRatioMin)
    .max(STRENGTH_LIMITS.derivedRatioMax)
    .nullable(),
  /** True where the reference is modelled, not measured (derived lifts, D2, D6). */
  approximate: z.boolean(),
});
export type StrengthReference = z.infer<typeof StrengthReferenceSchema>;

/** One cohort row (`strength_cohorts`): the app's users of a lift and a group (AC8, AC14). */
export const StrengthCohortSchema = z.object({
  exerciseId: z.uuid(),
  sex: StrengthGroupSchema,
  n: z.number().int().nonnegative(),
  /** Null below 50 users; cut to the 5th–95th percentiles below 200 (AC14). */
  quantiles: QuantilesSchema.nullable(),
  includesSynthetic: z.boolean(),
  computedAt: z.iso.datetime({ offset: true }),
});
export type StrengthCohort = z.infer<typeof StrengthCohortSchema>;

/**
 * The blended lookup table of a lift (ratio → percentile), sent with the standing so the device
 * computes a new record's percentile offline (Assumptions, AC15). Ratios rise, percentiles never fall.
 */
export const PercentileTableSchema = z
  .array(
    z.object({
      ratio: z.number().positive(),
      percentile: z.number().min(0).max(100),
    }),
  )
  .min(2);
export type PercentileTable = z.infer<typeof PercentileTableSchema>;

/**
 * A percentile: `exact` inside the table's points, or `below` / `above` its extreme points ("menos del
 * 5 %", "más del 95 %"), when `value` is the extreme point (AC7).
 */
export const PercentileSchema = z.object({
  value: z.number().int().min(0).max(100),
  bound: z.enum(['exact', 'below', 'above']),
});
export type Percentile = z.infer<typeof PercentileSchema>;

/**
 * Why a lift has no percentile (AC9, AC12): `not_enough_data` (no reference and fewer than 50 users
 * of the group), `no_reference` (an exercise of the user's own, never compared) or `implausible` (a
 * ratio above the plausibility bound: no percentile line, Safety).
 */
export const StrengthReasonSchema = z.enum(['not_enough_data', 'no_reference', 'implausible']);
export type StrengthReason = z.infer<typeof StrengthReasonSchema>;

/** One lift of the user's standing (AC6, AC9, AC10). */
export const StrengthLiftStandingSchema = z.object({
  exerciseId: z.uuid(),
  name: z.string(),
  /** The best estimated 1RM of the window, from sets of 1–10 reps, and the set it comes from. */
  bestE1rmKg: z.number().positive(),
  bestDate: IsoDateSchema,
  bestSet: z.object({ weightKg: z.number().positive(), reps: z.number().int().positive() }),
  bodyWeightKg: z.number().positive(),
  /** Rounded to 0.01. */
  ratio: z.number().positive(),
  percentile: PercentileSchema.nullable(),
  /** "Aproximado": a derived or modelled reference (AC10). */
  approximate: z.boolean(),
  /** A derived lift's anchor ("calculado a partir del press banca", AC10). */
  anchor: z.object({ exerciseId: z.uuid(), name: z.string() }).nullable(),
  league: LeagueSchema.nullable(),
  /**
   * The plausibility bound: 1.5 × the reference's highest point (or the app's 95th percentile). A new
   * record above it gets no percentile line (Safety); null without a reference nor a cohort.
   */
  maxRatio: z.number().positive().nullable(),
  /** The app's users of the lift and group, and their weight in the blend (0 below 50). */
  cohort: z.object({ n: z.number().int().nonnegative(), appWeight: z.number().min(0).max(1) }),
  table: PercentileTableSchema.nullable(),
  reason: StrengthReasonSchema.nullable(),
  /**
   * A set above the plausibility bound was left out of the ranking (a typo or a test entry): the card
   * asks to check it. The lift ranks with its best plausible set.
   */
  implausibleSet: z.boolean(),
});
export type StrengthLiftStanding = z.infer<typeof StrengthLiftStandingSchema>;

/**
 * Whether comparisons show: `on`; `off` (the setting, AC13); `teen`, `ed_soft_stop` or `low_bmi`
 * (also `low_target_bmi`, AC5); `pregnancy` (decision D10); `choose_group` (sex `other` without a
 * group, D5).
 */
export const StrengthStatusSchema = z.enum([
  'on',
  'off',
  'teen',
  'ed_soft_stop',
  'low_bmi',
  'pregnancy',
  'choose_group',
]);
export type StrengthStatus = z.infer<typeof StrengthStatusSchema>;

/** The setting of AC13 (and D5's group for sex `other`). */
export const StrengthComparisonSchema = z.object({
  enabled: z.boolean(),
  /** Only for sex `other`; null otherwise or until chosen. */
  group: StrengthGroupSchema.nullable(),
});
export type StrengthComparison = z.infer<typeof StrengthComparisonSchema>;

/**
 * `GET /me/strength/standing` (AC10, AC12, AC14, AC15): only the user's own standing and aggregate
 * tables. Lifts and the overall league are empty unless the status is `on`.
 */
export const StrengthStandingResponseSchema = z.object({
  status: StrengthStatusSchema,
  comparison: StrengthComparisonSchema,
  /** The group the user is compared with ("de los hombres" / "de las mujeres"); null unless `on`. */
  group: StrengthGroupSchema.nullable(),
  overall: z
    .object({
      league: LeagueSchema,
      percentile: z.number().int().min(0).max(100),
      exerciseIds: z.array(z.uuid()).min(1).max(STRENGTH_LIMITS.overallLifts),
    })
    .nullable(),
  /** Best first: with a percentile by percentile, then the rest by name. */
  lifts: z.array(StrengthLiftStandingSchema),
  computedAt: z.iso.datetime({ offset: true }),
});
export type StrengthStandingResponse = z.infer<typeof StrengthStandingResponseSchema>;

/**
 * The device's day (decision D11): the 365-day window and the age band end on it, so a session logged
 * after midnight in Spain (still yesterday in UTC) counts at once.
 */
export const StrengthStandingQuerySchema = z.object({
  locale: LocaleSchema.default('es'),
  today: IsoDateSchema,
});
export type StrengthStandingQuery = z.infer<typeof StrengthStandingQuerySchema>;

/** `PUT /me/strength/comparison` (AC13, D5). `group` is accepted only from a user with sex `other`. */
export const StrengthComparisonRequestSchema = z.object({
  enabled: z.boolean(),
  group: StrengthGroupSchema.nullable().optional(),
});
export type StrengthComparisonRequest = z.infer<typeof StrengthComparisonRequestSchema>;
