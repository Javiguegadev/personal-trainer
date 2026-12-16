import { sql } from 'drizzle-orm';
import {
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import {
  proLinkStatusEnum,
  proProposalKindEnum,
  proProposalStatusEnum,
  proStatusEnum,
} from './enums';
import { profiles } from './profiles';

/**
 * Professional accounts (spec 022 part a). A professional is a user first: the professional side hangs
 * from the profile. Every write goes through apps/api; RLS gives each user read access to their own
 * rows only, and never to another user's health tables (AC21).
 */

const SCOPES = sql`array['nutrition', 'training']::text[]`;

/** The professional side of an account (AC1, AC2), checked by hand with `pro:review`. */
export const professionalProfiles = pgTable(
  'professional_profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** `ProfessionSchema`: one or both. */
    professions: text('professions').array().notNull(),
    fullName: text('full_name').notNull(),
    registryBody: text('registry_body'),
    registryNo: text('registry_no'),
    country: char('country', { length: 2 }).notNull(),
    status: proStatusEnum('status').notNull().default('pending'),
    /** Why it was rejected or suspended, shown to the professional. */
    statusReason: text('status_reason'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    /** Wrong link codes entered since `wrong_codes_since` (AC4, D2): 429 after 10 in an hour. */
    wrongCodes: integer('wrong_codes').notNull().default(0),
    wrongCodesSince: timestamp('wrong_codes_since', { withTimezone: true }),
  },
  (t) => [
    check(
      'professional_profiles_professions',
      sql`cardinality(${t.professions}) between 1 and 2 and ${t.professions} <@ ${SCOPES}`,
    ),
    check('professional_profiles_country', sql`${t.country} = 'ES'`),
    check(
      'professional_profiles_text_lengths',
      sql`char_length(${t.fullName}) between 3 and 120 and coalesce(char_length(${t.registryBody}), 0) <= 120 and coalesce(char_length(${t.registryNo}), 0) <= 40 and coalesce(char_length(${t.statusReason}), 0) <= 500`,
    ),
    check('professional_profiles_wrong_codes', sql`${t.wrongCodes} >= 0`),
    pgPolicy('professional_profiles_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/** The client's one live link code (AC3): only its hash is kept; a new code replaces the old one. */
export const proLinkCodes = pgTable(
  'pro_link_codes',
  {
    clientId: uuid('client_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** SHA-256 of the normalized code, in hex (D4). */
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('pro_link_codes_hash_idx').on(t.codeHash),
    pgPolicy('pro_link_codes_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.clientId} = ${authUid}`,
    }),
  ],
);

/**
 * A link between a client and a professional (AC4–AC9). Pending until the client accepts it with the
 * scopes; ended links are kept for the history and the export. One open link per pair, and one active
 * link per client and scope (D1).
 */
export const proLinks = pgTable(
  'pro_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    proId: uuid('pro_id')
      .notNull()
      .references(() => professionalProfiles.userId, { onDelete: 'cascade' }),
    /** `ProScopeSchema`: empty while pending. */
    scopes: text('scopes')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    status: proLinkStatusEnum('status').notNull().default('pending'),
    /** The professional's private label for the client. */
    clientLabel: text('client_label').notNull(),
    consentVersion: text('consent_version'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    /** `ProLinkEndedBySchema`. */
    endedBy: text('ended_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('pro_links_pro_status_idx').on(t.proId, t.status),
    index('pro_links_client_status_idx').on(t.clientId, t.status),
    uniqueIndex('pro_links_open_pair_idx')
      .on(t.clientId, t.proId)
      .where(sql`${t.status} <> 'ended'`),
    uniqueIndex('pro_links_active_nutrition_idx')
      .on(t.clientId)
      .where(sql`${t.status} = 'active' and 'nutrition' = any(${t.scopes})`),
    uniqueIndex('pro_links_active_training_idx')
      .on(t.clientId)
      .where(sql`${t.status} = 'active' and 'training' = any(${t.scopes})`),
    check(
      'pro_links_scopes',
      sql`cardinality(${t.scopes}) <= 2 and ${t.scopes} <@ ${SCOPES} and (${t.status} <> 'pending' or cardinality(${t.scopes}) = 0) and (${t.status} <> 'active' or cardinality(${t.scopes}) >= 1)`,
    ),
    check(
      'pro_links_accepted',
      sql`${t.status} <> 'active' or (${t.acceptedAt} is not null and ${t.consentVersion} is not null)`,
    ),
    check(
      'pro_links_ended',
      sql`(${t.status} = 'ended') = (${t.endedAt} is not null and ${t.endedBy} in ('client', 'pro', 'system'))`,
    ),
    check('pro_links_label_length', sql`char_length(${t.clientLabel}) between 1 and 40`),
    check('pro_links_not_self', sql`${t.clientId} <> ${t.proId}`),
    pgPolicy('pro_links_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.clientId} = ${authUid} or ${t.proId} = ${authUid}`,
    }),
  ],
);

/** The history of a link (AC9): requested, accepted, scope changed, ended, and the proposals (b). */
export const proLinkEvents = pgTable(
  'pro_link_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkId: uuid('link_id')
      .notNull()
      .references(() => proLinks.id, { onDelete: 'cascade' }),
    /** `ProLinkEventKindSchema`. */
    kind: text('kind').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    /** `{ scopes?, endedBy?, proposalKind? }` of the event. */
    detail: jsonb('detail').$type<{ scopes?: string[]; endedBy?: string; proposalKind?: string }>(),
  },
  (t) => [
    index('pro_link_events_link_at_idx').on(t.linkId, t.at),
    check(
      'pro_link_events_kind',
      sql`${t.kind} in ('requested', 'accepted', 'scope_changed', 'ended', 'proposal_sent', 'proposal_accepted', 'proposal_rejected', 'proposal_withdrawn', 'proposal_expired')`,
    ),
    pgPolicy('pro_link_events_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`exists (select 1 from pro_links l where l.id = ${t.linkId} and (l.client_id = ${authUid} or l.pro_id = ${authUid}))`,
    }),
  ],
);

/**
 * A professional's proposal to a client (part b, AC11–AC18): a plan of days, a routine or the targets.
 * Nothing changes until the client accepts. `payload` is `ProposalContentSchema`, checked by the API
 * when written and when read. The link and the professional are set to null when the professional's
 * account goes (D30): the proposals the client accepted stay, the others are deleted with the account.
 */
export const proProposals = pgTable(
  'pro_proposals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkId: uuid('link_id').references(() => proLinks.id, { onDelete: 'set null' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    proId: uuid('pro_id').references(() => professionalProfiles.userId, { onDelete: 'set null' }),
    kind: proProposalKindEnum('kind').notNull(),
    payload: jsonb('payload').notNull(),
    note: text('note'),
    status: proProposalStatusEnum('status').notNull().default('pending'),
    /** A plan's first and last day: it expires once the last one has passed (D34). */
    firstDate: date('first_date', { mode: 'string' }),
    lastDate: date('last_date', { mode: 'string' }),
    /** A routine or targets proposal expires 14 days after it was sent (AC18). */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /** The client's reason for a rejection (AC18). */
    reason: text('reason'),
  },
  (t) => [
    index('pro_proposals_link_status_idx').on(t.linkId, t.status),
    index('pro_proposals_client_sent_idx').on(t.clientId, t.sentAt),
    index('pro_proposals_pro_idx').on(t.proId),
    check(
      'pro_proposals_dates',
      sql`case when ${t.kind} = 'plan' then ${t.firstDate} is not null and ${t.lastDate} >= ${t.firstDate} and ${t.expiresAt} is null else ${t.firstDate} is null and ${t.lastDate} is null and ${t.expiresAt} is not null end`,
    ),
    check('pro_proposals_decided', sql`(${t.status} = 'pending') = (${t.decidedAt} is null)`),
    check(
      'pro_proposals_text_lengths',
      sql`coalesce(char_length(${t.note}), 0) <= 500 and coalesce(char_length(${t.reason}), 0) <= 500`,
    ),
    pgPolicy('pro_proposals_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.clientId} = ${authUid} or ${t.proId} = ${authUid}`,
    }),
  ],
);

/**
 * The targets a client accepted from their nutritionist (AC17), used instead of the computed ones
 * while the profile allows them; `core` checks them when stored and when read, and the first read that
 * finds them unsafe sets `suspended_at` (D29). One per client; removing it brings back the computed ones.
 */
export const targetOverrides = pgTable(
  'target_overrides',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kcal: integer('kcal').notNull(),
    proteinG: integer('protein_g').notNull(),
    carbsG: integer('carbs_g').notNull(),
    fatG: integer('fat_g').notNull(),
    /** Who proposed them ("Objetivos de Ana"), through the proposal and its professional. */
    proposalId: uuid('proposal_id').references(() => proProposals.id, { onDelete: 'set null' }),
    setAt: timestamp('set_at', { withTimezone: true }).notNull().defaultNow(),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    /**
     * "Volver a mis objetivos calculados": the row stays, so the weekly review knows when the targets
     * in use changed (D38) and the export keeps it; a new override clears it.
     */
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    check(
      'target_overrides_values',
      sql`${t.kcal} > 0 and ${t.proteinG} >= 0 and ${t.carbsG} >= 0 and ${t.fatG} >= 0`,
    ),
    pgPolicy('target_overrides_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
