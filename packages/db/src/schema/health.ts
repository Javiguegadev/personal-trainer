import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgPolicy,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { healthPlatformEnum, hrvMethodEnum } from './enums';
import { profiles } from './profiles';
import { workouts } from './training';

const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * What the watch says of one day (spec 040): when the main sleep started and ended, its phases, the
 * resting heart rate and the night's variability. Beside `daily_checkins`, which stays the user's own
 * record; apart from it because check-ins reach AI contexts and professionals and these values must not
 * (ADR 010). Deleted for good, never kept as a tombstone.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const healthDays = pgTable(
  'health_days',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    platform: healthPlatformEnum('platform').notNull(),
    sleepStartedAt: timestamp('sleep_started_at', { withTimezone: true }),
    sleepEndedAt: timestamp('sleep_ended_at', { withTimezone: true }),
    lightMinutes: smallint('light_minutes'),
    deepMinutes: smallint('deep_minutes'),
    remMinutes: smallint('rem_minutes'),
    awakeMinutes: smallint('awake_minutes'),
    awakenings: smallint('awakenings'),
    restingHr: smallint('resting_hr'),
    hrvMs: real('hrv_ms'),
    /** SDNN and RMSSD are different measures: never compared (AC9). */
    hrvMethod: hrvMethodEnum('hrv_method'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.localDate] }),
    check(
      'health_days_sleep_times',
      sql`case when ${t.sleepStartedAt} is null then ${t.sleepEndedAt} is null else coalesce(${t.sleepEndedAt} > ${t.sleepStartedAt}, false) end`,
    ),
    // The phases come together, and only with the times of the night.
    check(
      'health_days_phases',
      sql`num_nonnulls(${t.lightMinutes}, ${t.deepMinutes}, ${t.remMinutes}, ${t.awakeMinutes}, ${t.awakenings}) in (0, 5) and (${t.lightMinutes} is null or ${t.sleepStartedAt} is not null)`,
    ),
    check(
      'health_days_phases_range',
      sql`${t.lightMinutes} is null or (${t.lightMinutes} between 0 and 960 and ${t.deepMinutes} between 0 and 960 and ${t.remMinutes} between 0 and 960 and ${t.awakeMinutes} between 0 and 960 and ${t.awakenings} between 0 and 200)`,
    ),
    check(
      'health_days_resting_hr_range',
      sql`${t.restingHr} is null or ${t.restingHr} between 25 and 150`,
    ),
    check(
      'health_days_hrv',
      sql`(${t.hrvMs} is null) = (${t.hrvMethod} is null) and (${t.hrvMs} is null or ${t.hrvMs} between 1 and 300)`,
    ),
    pgPolicy('health_days_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/**
 * What the watch adds to a workout (spec 040): distance, heart rate and time per zone. The workout may
 * be an imported one or a session the user logged that the watch recorded too (AC13), so the store's id
 * lives here. Apart from `workouts` for the same reason as `health_days`.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const workoutMetrics = pgTable(
  'workout_metrics',
  {
    workoutId: uuid('workout_id')
      .primaryKey()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    platform: healthPlatformEnum('platform').notNull(),
    /** The store's workout the values come from: deleted there, deleted here (AC14). */
    externalId: text('external_id').notNull(),
    distanceM: integer('distance_m'),
    avgHr: smallint('avg_hr'),
    maxHr: smallint('max_hr'),
    /** Seconds in each of the five zones, and the estimated maximum they were computed from. */
    zoneSeconds: integer('zone_seconds').array(),
    zoneMaxHr: smallint('zone_max_hr'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('workout_metrics_user_idx').on(t.userId),
    uniqueIndex('workout_metrics_store_idx').on(t.userId, t.platform, t.externalId),
    check('workout_metrics_external_id_length', sql`length(${t.externalId}) between 1 and 128`),
    check(
      'workout_metrics_distance_range',
      sql`${t.distanceM} is null or ${t.distanceM} between 1 and 1000000`,
    ),
    check(
      'workout_metrics_hr_range',
      sql`(${t.avgHr} is null or ${t.avgHr} between 30 and 240) and (${t.maxHr} is null or ${t.maxHr} between 30 and 240) and (${t.zoneMaxHr} is null or ${t.zoneMaxHr} between 30 and 240)`,
    ),
    check(
      'workout_metrics_zones',
      sql`(${t.zoneSeconds} is null) = (${t.zoneMaxHr} is null) and (${t.zoneSeconds} is null or cardinality(${t.zoneSeconds}) = 5)`,
    ),
    pgPolicy('workout_metrics_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
