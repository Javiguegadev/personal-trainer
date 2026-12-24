import { z } from 'zod';
import { IsoDateSchema } from './profile';

/**
 * Weekly challenges, points and achievements (spec 036, E8). `@pt/core` picks the challenges and counts
 * them; the texts are fixed, without AI. Nothing here reads calories, weight, loads or minutes, asks for
 * more training than planned, or is ever lost. PROVISIONAL: every number waits for the professional
 * review; changing one means a new `version`.
 */
export const CHALLENGE_RULES = {
  version: 'challenges-v1',
  /** The complete weeks before that make the user's usual. */
  usualWeeks: 4,
  /** Weeks with data of a kind needed for its usual. */
  minWeeks: 2,
  /** One per area (AC1). */
  offersMax: 3,
  /** Kinds offered in the last weeks go last. */
  repeatWeeks: 2,
  /** What a completed challenge gives, whatever its kind or target. */
  points: 20,
  /** The target is the usual plus one, inside these bounds: never more than 5 days of 7. */
  targets: {
    plan_done: { min: 2, max: 5 },
    protein_days: { min: 2, max: 5 },
    fiber_days: { min: 2, max: 5 },
    water_days: { min: 2, max: 5 },
    plan_meals: { min: 2, max: 5 },
    log_days: { min: 3, max: 5 },
    checkin_days: { min: 3, max: 5 },
  },
} as const;

const datetime = z.iso.datetime({ offset: true });
const points = z.number().int().min(0);

// ── Challenges ───────────────────────────────────────────────────────────────────────────────────

/** In the order of the spec's table, which breaks the ties. */
export const ChallengeKindSchema = z.enum([
  'plan_done',
  'protein_days',
  'fiber_days',
  'water_days',
  'plan_meals',
  'log_days',
  'checkin_days',
]);
export type ChallengeKind = z.infer<typeof ChallengeKindSchema>;

export type ChallengeArea = 'training' | 'food' | 'habits';
export const CHALLENGE_AREAS = {
  plan_done: 'training',
  protein_days: 'food',
  fiber_days: 'food',
  water_days: 'habits',
  plan_meals: 'food',
  log_days: 'food',
  checkin_days: 'habits',
} as const satisfies Record<ChallengeKind, ChallengeArea>;

/** What a new account is offered, at the minimum target. */
export const STARTER_CHALLENGES = [
  'log_days',
  'checkin_days',
  'plan_meals',
] as const satisfies readonly ChallengeKind[];

/** A challenge as stored for the week: its numbers do not change (AC2). */
export const ChallengeOfferSchema = z.object({
  kind: ChallengeKindSchema,
  /** The median of the weeks before; null for a new account. */
  usual: z.number().int().min(0).max(7).nullable(),
  target: z.number().int().min(2).max(5),
});
export type ChallengeOffer = z.infer<typeof ChallengeOfferSchema>;

export const WeeklyChallengeSchema = z.object({
  weekStart: IsoDateSchema,
  /** `available`: false once reached, or when it no longer fits in the days left (AC4). */
  offers: z
    .array(ChallengeOfferSchema.extend({ available: z.boolean() }))
    .max(CHALLENGE_RULES.offersMax),
  chosen: z
    .object({
      kind: ChallengeKindSchema,
      target: z.number().int(),
      /** Never above the target. */
      progress: z.number().int().min(0),
    })
    .nullable(),
  /** Final: deleting a log later changes nothing (AC7). */
  completedOn: IsoDateSchema.nullable(),
});
export type WeeklyChallenge = z.infer<typeof WeeklyChallengeSchema>;

// ── Achievements ─────────────────────────────────────────────────────────────────────────────────

export const AchievementAreaSchema = z.enum([
  'training',
  'strength',
  'constancy',
  'kitchen',
  'challenges',
]);
export type AchievementArea = z.infer<typeof AchievementAreaSchema>;

export const AchievementCodeSchema = z.enum([
  'first_workout',
  'workout_days_10',
  'workout_days_50',
  'workout_days_100',
  'first_record',
  'records_5',
  'weeks_4',
  'weeks_12',
  'weeks_26',
  'first_recipe',
  'planned_week',
  'challenges_1',
  'challenges_5',
  'challenges_20',
]);
export type AchievementCode = z.infer<typeof AchievementCodeSchema>;

/** `count`: how many of its thing it takes (days, exercises, weeks, challenges). */
export const ACHIEVEMENTS = {
  first_workout: { area: 'training', count: 1, points: 10 },
  workout_days_10: { area: 'training', count: 10, points: 20 },
  workout_days_50: { area: 'training', count: 50, points: 30 },
  workout_days_100: { area: 'training', count: 100, points: 50 },
  first_record: { area: 'strength', count: 1, points: 10 },
  records_5: { area: 'strength', count: 5, points: 30 },
  weeks_4: { area: 'constancy', count: 4, points: 20 },
  weeks_12: { area: 'constancy', count: 12, points: 30 },
  weeks_26: { area: 'constancy', count: 26, points: 50 },
  first_recipe: { area: 'kitchen', count: 1, points: 10 },
  planned_week: { area: 'kitchen', count: 1, points: 20 },
  challenges_1: { area: 'challenges', count: 1, points: 10 },
  challenges_5: { area: 'challenges', count: 5, points: 30 },
  challenges_20: { area: 'challenges', count: 20, points: 50 },
} as const satisfies Record<
  AchievementCode,
  { area: AchievementArea; count: number; points: number }
>;

export const UserAchievementSchema = z.object({
  code: AchievementCodeSchema,
  /** The user's local date it was reached, also for what they had done before (AC9). */
  earnedOn: IsoDateSchema,
  points,
});
export type UserAchievement = z.infer<typeof UserAchievementSchema>;

// ── The API ──────────────────────────────────────────────────────────────────────────────────────

/** `GET /me/challenges?today=`: the user's local date. */
export const ChallengesQuerySchema = z.object({ today: IsoDateSchema });
export type ChallengesQuery = z.infer<typeof ChallengesQuerySchema>;

/** `off`: the user's switch (AC17). `hidden`: a safety rule, without saying which (AC13). */
export const ChallengesStatusSchema = z.enum(['on', 'off', 'hidden']);
export type ChallengesStatus = z.infer<typeof ChallengesStatusSchema>;

export const ChallengesResponseSchema = z.object({
  status: ChallengesStatusSchema,
  /** Null when not `on`, and until the next Monday after a safety rule is lifted (AC13). */
  week: WeeklyChallengeSchema.nullable(),
  /** The oldest first. */
  achievements: z.array(UserAchievementSchema),
  /** Completed challenges plus achievements: it never goes down (AC12). */
  points,
  /** What the app has not told yet (AC7, AC10). */
  unseen: z.object({
    challenges: z.array(
      z.object({
        weekStart: IsoDateSchema,
        kind: ChallengeKindSchema,
        target: z.number().int(),
        points,
      }),
    ),
    achievements: z.array(AchievementCodeSchema),
    /** Reached before the challenges existed for this user: one line on the screen, no toast. */
    recognised: z.array(AchievementCodeSchema),
  }),
});
export type ChallengesResponse = z.infer<typeof ChallengesResponseSchema>;

export const ChallengeWeekParamSchema = z.object({ weekStart: IsoDateSchema });
export type ChallengeWeekParam = z.infer<typeof ChallengeWeekParamSchema>;

/** `PUT /me/challenges/{weekStart}`: null drops the choice (AC3). Answers `ChallengesResponse`. */
export const ChooseChallengeRequestSchema = z.object({
  kind: ChallengeKindSchema.nullable(),
  today: IsoDateSchema,
});
export type ChooseChallengeRequest = z.infer<typeof ChooseChallengeRequestSchema>;

/** `POST /me/challenges/seen`: what the app has told. */
export const ChallengesSeenRequestSchema = z.object({
  challenges: z.array(IsoDateSchema).max(10),
  achievements: z.array(AchievementCodeSchema).max(AchievementCodeSchema.options.length),
});
export type ChallengesSeenRequest = z.infer<typeof ChallengesSeenRequestSchema>;

/** `PUT /me/challenges/settings`: "Retos y logros" (AC17). */
export const ChallengesSettingsSchema = z.object({ enabled: z.boolean() });
export type ChallengesSettings = z.infer<typeof ChallengesSettingsSchema>;

/** A week of challenges in "Descargar mis datos" (AC18). */
export const ExportedWeeklyChallengeSchema = z.object({
  weekStart: IsoDateSchema,
  offers: z.array(ChallengeOfferSchema),
  chosenKind: ChallengeKindSchema.nullable(),
  completedOn: IsoDateSchema.nullable(),
  points,
  rulesVersion: z.string(),
  createdAt: datetime,
});
export type ExportedWeeklyChallenge = z.infer<typeof ExportedWeeklyChallengeSchema>;
