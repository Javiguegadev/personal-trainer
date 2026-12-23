import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { pushPlatformEnum } from './enums';
import { profiles } from './profiles';

/**
 * The phones the API pushes to (spec 034 AC9), one row per device with a pushed kind on. The token is a
 * credential: never returned, exported or logged. It is unique, so a phone that changes account moves with
 * it. RLS without policies: only the API reads it.
 */
export const pushDevices = pgTable(
  'push_devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    platform: pushPlatformEnum('platform').notNull(),
    /** The language of the texts. */
    locale: text('locale').notNull(),
    /** IANA name, for the quiet hours. */
    timeZone: text('time_zone').notNull(),
    proposal: boolean('proposal').notNull(),
    ready: boolean('ready').notNull(),
    /** Minutes after midnight, crossing it or not; both null: no quiet hours. */
    quietStart: smallint('quiet_start'),
    quietEnd: smallint('quiet_end'),
    /** Expo's ticket of the last push, whose receipt says whether the device still exists (AC12). */
    lastTicketId: text('last_ticket_id'),
    lastProposalPushAt: timestamp('last_proposal_push_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Refreshed each time the app opens; a row 90 days old goes in the daily cron. */
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('push_devices_user_idx').on(t.userId),
    check('push_devices_locale', sql`${t.locale} in ('es', 'en')`),
    check('push_devices_kind', sql`${t.proposal} or ${t.ready}`),
    check(
      'push_devices_quiet',
      sql`case when ${t.quietStart} is null or ${t.quietEnd} is null then ${t.quietStart} is null and ${t.quietEnd} is null else ${t.quietStart} between 0 and 1439 and ${t.quietEnd} between 0 and 1439 and ${t.quietStart} <> ${t.quietEnd} end`,
    ),
  ],
).enableRLS();
