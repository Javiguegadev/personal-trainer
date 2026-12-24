import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid, authUsers } from 'drizzle-orm/supabase';
import { aiJobStatusEnum } from './enums';
import { profiles } from './profiles';

/**
 * The long AI work of a premium feature (spec 028, ADR 009): started by the feature's route, run after
 * its 202 response, polled by the app. Holds the request, the minimal snapshot the model saw and the
 * result, so it is health data: deleted 30 days after it was created (the daily cron), exported and
 * deleted with the account. A job still `running` 300 s after it started is read as failed `timeout`.
 * RLS: users may only read their own jobs; every write goes through apps/api.
 */
export const aiJobs = pgTable(
  'ai_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** `AiJobKindSchema`: also the feature's cap and `ai_usage.feature`. */
    kind: text('kind').notNull(),
    status: aiJobStatusEnum('status').notNull().default('running'),
    /** `AiJobStepSchema` while running; null once finished. */
    step: text('step'),
    /** `AiJobFailureSchema`, only when failed. */
    failure: text('failure'),
    /** A retry with the same id finds the same job (AC2). */
    clientRequestId: uuid('client_request_id').notNull(),
    input: jsonb('input').notNull(),
    snapshot: jsonb('snapshot'),
    result: jsonb('result'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    /** When the app showed the finished job (AC4). */
    seenAt: timestamp('seen_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ai_jobs_user_request_idx').on(t.userId, t.clientRequestId),
    // One running job per user and kind (AC2): a second start answers 409 with this one.
    uniqueIndex('ai_jobs_one_running_idx')
      .on(t.userId, t.kind)
      .where(sql`${t.status} = 'running'`),
    // The day's jobs of a kind (the cap) and the unseen ones (AC4).
    index('ai_jobs_user_created_idx').on(t.userId, t.createdAt.desc()),
    // The daily cron deletes the expired ones over all users (AC7).
    index('ai_jobs_created_idx').on(t.createdAt),
    check(
      'ai_jobs_failure_when_failed',
      sql`(${t.status} = 'failed') = (${t.failure} is not null)`,
    ),
    check(
      'ai_jobs_finished_when_not_running',
      sql`(${t.status} = 'running') = (${t.finishedAt} is null)`,
    ),
    pgPolicy('ai_jobs_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/**
 * One row per Claude call: cost metering and rate limits (spec 001 AC12). Holds no health data, so
 * deleting the account only unlinks the rows (`set null`) to keep cost accounting.
 */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => authUsers.id, { onDelete: 'set null' }),
    feature: text('feature').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 10, scale: 6, mode: 'number' }).notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    /**
     * ok | error | refusal | max_tokens | invalid_output, or `ungrounded:<reason>` for an assistant
     * answer that @pt/core refused (spec 015 AC7: the reason, never the text).
     */
    status: text('status').notNull(),
    /** The AI job the call belonged to (spec 028 AC6): a job's cost is the sum of its rows. */
    jobId: uuid('job_id').references((): AnyPgColumn => aiJobs.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ai_usage_user_feature_created_idx').on(t.userId, t.feature, t.createdAt.desc()),
    // The day's spend over all users, before every model call (spec 018 AC14).
    index('ai_usage_created_idx').on(t.createdAt),
    // A job's `on delete set null` finds its rows without scanning the table.
    index('ai_usage_job_idx')
      .on(t.jobId)
      .where(sql`${t.jobId} is not null`),
    pgPolicy('ai_usage_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
