import type { AchievementCode, ChallengeKind, ChallengeOffer } from '@pt/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { profiles } from './profiles';

/**
 * The challenges offered in a user's week (spec 036): stored on the week's first read with their numbers,
 * the one the user chose and, once completed, its date and points. A completed one is final. With
 * `user_achievements` it is the points ledger: the total is always their sum.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const weeklyChallenges = pgTable(
  'weekly_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** The Monday of the week (user's local dates). */
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    offers: jsonb('offers').$type<ChallengeOffer[]>().notNull(),
    /** One of the offers (`ChallengeKindSchema`). */
    chosenKind: text('chosen_kind').$type<ChallengeKind>(),
    completedOn: date('completed_on', { mode: 'string' }),
    points: smallint('points').notNull().default(0),
    /** When the app told it was completed (AC7). */
    seenAt: timestamp('seen_at', { withTimezone: true }),
    rulesVersion: text('rules_version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // Also the index of every read (by user, newest week first: the index scans backwards).
    unique('weekly_challenges_user_week_unique').on(t.userId, t.weekStart),
    // `CHALLENGE_RULES.offersMax`.
    check('weekly_challenges_offers', sql`jsonb_array_length(${t.offers}) <= 3`),
    check(
      'weekly_challenges_completed',
      sql`case when ${t.completedOn} is null then ${t.points} = 0 else ${t.chosenKind} is not null and ${t.points} > 0 end`,
    ),
    check('weekly_challenges_week_start_monday', sql`extract(isodow from ${t.weekStart}) = 1`),
    pgPolicy('weekly_challenges_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/**
 * The achievements a user has reached (spec 036): once each, never removed, with the points they gave.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const userAchievements = pgTable(
  'user_achievements',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** `AchievementCodeSchema`. */
    code: text('code').$type<AchievementCode>().notNull(),
    /** The user's local date it was reached. */
    earnedOn: date('earned_on', { mode: 'string' }).notNull(),
    /** Copied from the catalog when reached. */
    points: smallint('points').notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.code] }),
    check('user_achievements_points', sql`${t.points} > 0`),
    pgPolicy('user_achievements_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
