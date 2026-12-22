import type {
  AdaptationChange,
  AdaptationInputs,
  AdaptationTexts,
  ProgramSession,
} from '@pt/contracts';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { aiJobs } from './ai';
import { reviewStatusEnum } from './enums';
import { profiles } from './profiles';
import { workoutPrograms } from './training';

/**
 * The weekly training proposal (spec 031): one row per user and reviewed week, computed by core on the
 * first read from its Monday and stored with the numbers it used. "Aplicar" changes the routine once and
 * keeps the sessions it had in `before`, for "Deshacer"; an accepted lighter week is only its dates, the
 * routine stays as it is. The AI's texts live here, so they outlive the job (30 days).
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const trainingAdaptations = pgTable(
  'training_adaptations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** The Monday of the reviewed week (user's local dates). */
    weekStart: date('week_start', { mode: 'string' }).notNull(),
    programId: uuid('program_id').references(() => workoutPrograms.id, { onDelete: 'set null' }),
    status: reviewStatusEnum('status').notNull(),
    changes: jsonb('changes').$type<AdaptationChange[]>().notNull(),
    /** Reason codes (`AdaptationReasonSchema`). */
    reasons: text('reasons')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    inputs: jsonb('inputs').$type<AdaptationInputs>().notNull(),
    rulesVersion: text('rules_version').notNull(),
    /** The week's one explanation job (AC7). */
    aiJobId: uuid('ai_job_id').references(() => aiJobs.id, { onDelete: 'set null' }),
    /** Null until the job succeeds. */
    texts: jsonb('texts').$type<AdaptationTexts>(),
    /** The ids of the changes applied; empty until "Aplicar". */
    appliedIds: text('applied_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The routine's sessions before "Aplicar" and its write time after it, for "Deshacer" (AC13). */
    before: jsonb('before').$type<{ sessions: ProgramSession[]; appliedAt: string }>(),
    /** The accepted lighter week, both days included. */
    deloadFrom: date('deload_from', { mode: 'string' }),
    deloadTo: date('deload_to', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [
    // Also the index of every read (by user, newest week first: the index scans backwards).
    unique('training_adaptations_user_week_unique').on(t.userId, t.weekStart),
    // The foreign keys' `on delete set null` find their rows without scanning the table.
    index('training_adaptations_program_idx')
      .on(t.programId)
      .where(sql`${t.programId} is not null`),
    index('training_adaptations_ai_job_idx')
      .on(t.aiJobId)
      .where(sql`${t.aiJobId} is not null`),
    // Only a proposal with changes can be decided.
    check(
      'training_adaptations_status',
      sql`(${t.status} = 'no_change') = (jsonb_array_length(${t.changes}) = 0)`,
    ),
    check(
      'training_adaptations_decided',
      sql`(${t.status} in ('accepted', 'rejected')) = (${t.decidedAt} is not null)`,
    ),
    check(
      'training_adaptations_applied',
      sql`(${t.status} = 'accepted') = (cardinality(${t.appliedIds}) > 0)`,
    ),
    check(
      'training_adaptations_deload',
      sql`(${t.deloadFrom} is null and ${t.deloadTo} is null) or (${t.deloadFrom} is not null and ${t.deloadTo} is not null and ${t.deloadFrom} <= ${t.deloadTo} and ${t.status} = 'accepted')`,
    ),
    // Monday: ISO day of week 1.
    check('training_adaptations_week_start_monday', sql`extract(isodow from ${t.weekStart}) = 1`),
    pgPolicy('training_adaptations_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
