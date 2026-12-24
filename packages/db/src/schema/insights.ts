import type { InsightArea, InsightPattern, InsightTexts } from '@pt/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  jsonb,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { profiles } from './profiles';

/**
 * What stood out in a user's week (spec 035): one row per user and reviewed week, computed by core on the
 * first read from its Monday and stored with its numbers. A premium plan adds the AI's texts, already
 * checked by core; `ai_calls` counts the week's calls, failed ones included (AC8).
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const weeklyInsights = pgTable(
  'weekly_insights',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** The Monday of the reviewed week (user's local dates). */
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    patterns: jsonb('patterns').$type<InsightPattern[]>().notNull(),
    /** Areas with too little logged (`InsightAreaSchema`). */
    missing: text('missing')
      .array()
      .$type<InsightArea[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    rulesVersion: text('rules_version').notNull(),
    /** Null until the AI answers; they carry their language (AC10). */
    texts: jsonb('texts').$type<InsightTexts>(),
    aiCalls: smallint('ai_calls').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // Also the index of every read (by user, newest week first: the index scans backwards).
    unique('weekly_insights_user_week_unique').on(t.userId, t.weekStart),
    check('weekly_insights_patterns', sql`jsonb_array_length(${t.patterns}) <= 3`),
    // `INSIGHT_AI_LIMITS.callsPerWeek`.
    check('weekly_insights_ai_calls', sql`${t.aiCalls} between 0 and 3`),
    check('weekly_insights_week_start_monday', sql`extract(isodow from ${t.weekStart}) = 1`),
    pgPolicy('weekly_insights_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
