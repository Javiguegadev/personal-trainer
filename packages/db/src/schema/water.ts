import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { profiles } from './profiles';

/**
 * The water counter (spec 023): one row per entry, with a client-generated id (offline-safe `PUT`,
 * ADR 005). A delete keeps the row as a tombstone (`deleted_at`) so an older write cannot bring it back
 * (AC8); a later write of the user purges tombstones older than 30 days.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const waterEntries = pgTable(
  'water_entries',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** The user's day, with the day start of spec 010 AC6. */
    localDate: date('local_date', { mode: 'string' }).notNull(),
    /** WATER_LIMITS.entryMinMl and entryMaxMl in @pt/contracts. */
    ml: smallint('ml').notNull(),
    drankAt: timestamp('drank_at', { withTimezone: true }).notNull(),
    /** Device time of the write: the later one wins, also against a delete (AC8). */
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('water_entries_user_date_idx').on(t.userId, t.localDate),
    check('water_entries_ml_range', sql`${t.ml} between 10 and 2000`),
    pgPolicy('water_entries_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/**
 * The "Hace calor hoy" chip of a day (spec 023 AC4). The row stays when the chip is turned off, so an
 * older write from another device cannot turn it back on (the later `recorded_at` wins).
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const waterDays = pgTable(
  'water_days',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    hotDay: boolean('hot_day').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.localDate] }),
    pgPolicy('water_days_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
