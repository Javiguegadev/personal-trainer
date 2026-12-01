import { sql } from 'drizzle-orm';
import { check, index, pgPolicy, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { profiles } from './profiles';

/**
 * When the numbers-hidden mode (`ed_soft_stop`) was raised and lifted, and how (spec 017): the undo and
 * lift windows are computed from it on the server. It never holds the words that raised the flag
 * (spec 015 AC20). Exported with the account and deleted with it.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const safetyEvents = pgTable(
  'safety_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** `SafetyEventFlagSchema`. */
    flag: text('flag').notNull(),
    /** `SafetyEventActionSchema`: raised or lifted. */
    action: text('action').notNull(),
    /** `SafetyEventSourceSchema`: the assistant raised it; an undo or the user lifted it. */
    source: text('source').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Every read is the user's events in time order.
    index('safety_events_user_created_idx').on(t.userId, t.createdAt),
    check('safety_events_flag', sql`${t.flag} in ('ed_soft_stop')`),
    check('safety_events_action', sql`${t.action} in ('raised', 'lifted')`),
    // A raise comes from the assistant; a lift from an undo or the user.
    check(
      'safety_events_source',
      sql`(${t.action} = 'raised' and ${t.source} = 'assistant') or (${t.action} = 'lifted' and ${t.source} in ('undo', 'user'))`,
    ),
    pgPolicy('safety_events_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
