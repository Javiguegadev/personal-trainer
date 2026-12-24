import { z } from 'zod';
import { CHECKIN_LIMITS } from './checkin';
import { IsoDateSchema, WeightKgSchema } from './profile';
import { HealthPlatformSchema } from './record-source';
import { ActivityKindForLogSchema, ActivityTypeSchema, WORKOUT_LIMITS } from './training';
import { TargetsChangeSchema } from './weight';

/**
 * Limits of the health import (spec 027). The device summarises the samples: the API receives one sleep
 * value and one weight per day and one summary per workout, never raw samples.
 */
export const HEALTH_IMPORT_LIMITS = {
  /** Days the first sync reads, and any sync after a lost anchor or an expired token (D7, AC4). */
  windowDays: 28,
  /** How far before `today` a day may be (the window plus a margin for the day start and time zones). */
  daysBackMax: 31,
  sleepDaysMax: 31,
  weightDaysMax: 31,
  workoutsMax: 200,
  /** Imported workouts stop at this many a day, so the user keeps room for their own (D21). */
  workoutsPerDayMax: 6,
  deletedWorkoutIdsMax: 200,
  externalIdMax: 128,
  originNameMax: 60,
  /** A main sleep under 3 h or over 16 h gives no value (AC7). */
  sleepMinutesMin: 180,
  sleepMinutesMax: CHECKIN_LIMITS.sleepMinutesMax,
  /** A workout under 5 min or over 10 h is skipped (AC13). */
  workoutMinutesMin: WORKOUT_LIMITS.activityMinutesMin,
  workoutMinutesMax: WORKOUT_LIMITS.minutesMax,
} as const;

const datetime = z.iso.datetime({ offset: true });

const externalId = z.string().min(1).max(HEALTH_IMPORT_LIMITS.externalIdMax);

/** The main sleep of one local day: the day it ends in, with the day start of spec 010 (AC7). */
export const HealthSleepDaySchema = z.object({
  localDate: IsoDateSchema,
  minutes: z
    .number()
    .int()
    .min(HEALTH_IMPORT_LIMITS.sleepMinutesMin)
    .max(HEALTH_IMPORT_LIMITS.sleepMinutesMax),
  endedAt: datetime,
});
export type HealthSleepDay = z.infer<typeof HealthSleepDaySchema>;

/** The first reading of one local day, in kg (AC10). */
export const HealthWeightDaySchema = z.object({
  localDate: IsoDateSchema,
  weightKg: WeightKgSchema,
  measuredAt: datetime,
});
export type HealthWeightDay = z.infer<typeof HealthWeightDaySchema>;

/** One workout of the store, mapped by `mapHealthWorkout` in @pt/core (AC13). */
export const HealthWorkoutSchema = z.object({
  /** Its id in the store: an imported id is never imported again (AC14). */
  externalId,
  /** The local day it started on. */
  localDate: IsoDateSchema,
  startedAt: datetime,
  minutes: z
    .number()
    .int()
    .min(HEALTH_IMPORT_LIMITS.workoutMinutesMin)
    .max(HEALTH_IMPORT_LIMITS.workoutMinutesMax),
  kind: ActivityKindForLogSchema,
  activity: ActivityTypeSchema,
  /** A name in the user's language when the chip alone does not say it ("Entrenamiento de fuerza"). */
  name: z.string().trim().min(1).max(WORKOUT_LIMITS.nameMax).nullable(),
  /** The app that recorded it ("Garmin Connect"), when the store names one. */
  originName: z.string().trim().min(1).max(HEALTH_IMPORT_LIMITS.originNameMax).nullable(),
});
export type HealthWorkout = z.infer<typeof HealthWorkoutSchema>;

function uniqueBy<T>(
  items: readonly T[],
  key: (item: T) => string,
  path: string,
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const value = key(item);
    if (seen.has(value))
      ctx.addIssue({ code: 'custom', path: [path, index], message: 'duplicate' });
    seen.add(value);
  });
}

/** `POST /me/health/import` (AC17). */
export const HealthImportRequestSchema = z
  .object({
    platform: HealthPlatformSchema,
    sleep: z.array(HealthSleepDaySchema).max(HEALTH_IMPORT_LIMITS.sleepDaysMax),
    weights: z.array(HealthWeightDaySchema).max(HEALTH_IMPORT_LIMITS.weightDaysMax),
    workouts: z.array(HealthWorkoutSchema).max(HEALTH_IMPORT_LIMITS.workoutsMax),
    /** Store ids of workouts deleted in the store since the last sync (AC16). */
    deletedWorkoutIds: z.array(externalId).max(HEALTH_IMPORT_LIMITS.deletedWorkoutIdsMax),
    /** Device time of the sync: the time of every row it writes. */
    recordedAt: datetime,
    /** The user's local date. The API accepts it only within ±1 day of server UTC. */
    today: IsoDateSchema,
  })
  .superRefine((value, ctx) => {
    uniqueBy(value.sleep, (day) => day.localDate, 'sleep', ctx);
    uniqueBy(value.weights, (day) => day.localDate, 'weights', ctx);
    uniqueBy(value.workouts, (workout) => workout.externalId, 'workouts', ctx);
  });
export type HealthImportRequest = z.infer<typeof HealthImportRequestSchema>;

/** An imported weight more than 3 % away from the latest before it: the user confirms it (AC11). */
export const HealthHeldWeightSchema = HealthWeightDaySchema.extend({
  /** The latest weight before it, the one it was compared with. */
  previousKg: z.number(),
});
export type HealthHeldWeight = z.infer<typeof HealthHeldWeightSchema>;

export const HealthImportResponseSchema = z.object({
  sleep: z.object({ written: z.array(IsoDateSchema), skipped: z.array(IsoDateSchema) }),
  weights: z.object({
    written: z.array(IsoDateSchema),
    skipped: z.array(IsoDateSchema),
    held: z.array(HealthHeldWeightSchema),
  }),
  workouts: z.object({
    written: z.array(externalId),
    skipped: z.array(externalId),
    /** Copies deleted because the store deleted the workout and the user never edited it (AC16). */
    deleted: z.array(externalId),
  }),
  /** True when the profile has the numbers-hidden mode: no imported weight is used (AC10). */
  weightsIgnored: z.boolean(),
  /** As the weight route: null when the import did not change the targets (AC12). */
  targetsChange: TargetsChangeSchema.nullable(),
});
export type HealthImportResponse = z.infer<typeof HealthImportResponseSchema>;

/** Query of `DELETE /me/health/imported`: the targets may follow the weight log, which needs the day. */
export const HealthImportedDeleteQuerySchema = z.object({ today: IsoDateSchema });
export type HealthImportedDeleteQuery = z.infer<typeof HealthImportedDeleteQuerySchema>;

export const HealthImportedDeleteResponseSchema = z.object({
  /** Days whose imported sleep was cleared. */
  sleepDays: z.number().int().min(0),
  weights: z.number().int().min(0),
  workouts: z.number().int().min(0),
  /** As the weight route: the profile weight follows the weight log (AC6). */
  targetsChange: TargetsChangeSchema.nullable(),
});
export type HealthImportedDeleteResponse = z.infer<typeof HealthImportedDeleteResponseSchema>;
