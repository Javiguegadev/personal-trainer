import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { authUsers } from 'drizzle-orm/supabase';

/**
 * The closed beta's invite list (spec 018 AC7–AC9): the human's list, managed with the `beta:invite`
 * script. An email in lower case per row; deleting an account deletes its row. Not exported (it is the
 * human's list). RLS without policies: only the API reads it.
 */
export const betaInvites = pgTable(
  'beta_invites',
  {
    email: text('email').primaryKey(),
    /** Who the person is, for the human (`BETA_INVITE_LIMITS.noteMaxLength`). */
    note: text('note'),
    /** A lab account (spec 028 AC8): the premium features with the lab caps, set with `beta:invite lab`. */
    lab: boolean('lab').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('beta_invites_email_lower', sql`${t.email} = lower(${t.email})`),
    check('beta_invites_note_length', sql`char_length(${t.note}) <= 200`),
  ],
).enableRLS();

/**
 * Apple's refresh token of a Sign in with Apple account (spec 018 AC11), kept only to revoke it when the
 * account is deleted (App Store rule 5.1.1(v)). A credential: never returned, never exported. Linked to
 * auth.users because the sign-in happens before the profile exists; the API revokes the token before it
 * deletes the auth user, and the row goes with it. RLS without policies: only the API reads it.
 */
export const appleTokens = pgTable('apple_tokens', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => authUsers.id, { onDelete: 'cascade' }),
  refreshToken: text('refresh_token').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
