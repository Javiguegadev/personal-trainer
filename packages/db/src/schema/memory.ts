import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { memoryCategoryEnum, memorySourceEnum, memoryStatusEnum } from './enums';
import { profiles } from './profiles';

/**
 * What the AI remembers of a user (spec 032): short facts the user confirms before any prompt reads
 * them (`proposed` → `active`), never health data. "No recordar" leaves a `dismissed` row with the hash
 * and no text, so the same proposal does not return. Unanswered proposals are deleted after 30 days by
 * the daily cron. Exported with the account and deleted with it.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const userMemories = pgTable(
  'user_memories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    category: memoryCategoryEnum('category').notNull(),
    /** Null only once dismissed. */
    text: text('text'),
    source: memorySourceEnum('source').notNull(),
    /** `usual_food:breakfast:<food id>`: only for a pattern of the logs. */
    patternKey: text('pattern_key'),
    /**
     * `memoryHash` of the proposal as it was made (its normalized text, or the pattern key): an edit
     * keeps it, so the original wording is not proposed again.
     */
    textHash: text('text_hash').notNull(),
    status: memoryStatusEnum('status').notNull().default('proposed'),
    /** The user changed the wording. */
    edited: boolean('edited').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** When it was confirmed or dismissed. */
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [
    // Never the same proposal twice (AC6), also when two requests race.
    uniqueIndex('user_memories_user_hash_idx').on(t.userId, t.textHash),
    // The active ones before every prompt that reads them, and the list by state.
    index('user_memories_user_status_idx').on(t.userId, t.status),
    // The daily cron deletes the unanswered proposals over all users.
    index('user_memories_proposed_created_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'proposed'`),
    check(
      'user_memories_text_unless_dismissed',
      sql`(${t.status} = 'dismissed') = (${t.text} is null)`,
    ),
    check(
      'user_memories_text_length',
      sql`${t.text} is null or char_length(${t.text}) between 1 and 120`,
    ),
    check(
      'user_memories_pattern_key',
      sql`(${t.source} = 'pattern') = (${t.patternKey} is not null)`,
    ),
    check(
      'user_memories_decided_unless_proposed',
      sql`(${t.status} = 'proposed') = (${t.decidedAt} is null)`,
    ),
    pgPolicy('user_memories_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
