import { sql } from 'drizzle-orm';
import { check, date, index, pgPolicy, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { aiJobs } from './ai';
import { planContainerKindEnum, plannedOriginEnum } from './enums';
import { profiles } from './profiles';

/**
 * A plan accepted at once (spec 028, ADR 006): a proposed menu (spec 025) or an AI plan (E7), the days it
 * covers and, for an AI plan, the job that wrote it. Planned meal items (`meal`) and planned sessions
 * (`training`) point at it. "Quitar este menú" deletes its pending rows and keeps this row as a tombstone
 * (`deleted_at`), so an older write cannot bring it back (spec 013 AC23).
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const planContainers = pgTable(
  'plan_containers',
  {
    /** From the device, like planned rows, so an offline write can point items at it. */
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kind: planContainerKindEnum('kind').notNull(),
    origin: plannedOriginEnum('origin').notNull(),
    /** The job of an `ai` container; null for a menu, or once the job expired (30 days). */
    aiJobId: uuid('ai_job_id').references(() => aiJobs.id, { onDelete: 'set null' }),
    fromDate: date('from_date', { mode: 'string' }).notNull(),
    toDate: date('to_date', { mode: 'string' }).notNull(),
    /** Device time of the write: the later one wins, also against a delete. */
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // The containers that overlap a planner range (`GET /me/plan`).
    index('plan_containers_user_to_date_idx').on(t.userId, t.toDate),
    // A job's `on delete set null` finds its container without scanning the table.
    index('plan_containers_ai_job_idx')
      .on(t.aiJobId)
      .where(sql`${t.aiJobId} is not null`),
    check('plan_containers_origin', sql`${t.origin} in ('menu', 'ai')`),
    check('plan_containers_job_only_ai', sql`${t.origin} = 'ai' or ${t.aiJobId} is null`),
    // `PLAN_LIMITS.containerDaysMax`: 28 days, the first and the last included.
    check(
      'plan_containers_days',
      sql`${t.toDate} >= ${t.fromDate} and ${t.toDate} <= ${t.fromDate} + 27`,
    ),
    pgPolicy('plan_containers_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
