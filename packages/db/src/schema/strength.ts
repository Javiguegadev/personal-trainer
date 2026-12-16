import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import type { AgeBand, Quantiles } from '@pt/contracts';
import { sexEnum } from './enums';
import { knowledgeSources } from './food';
import { exercises } from './training';

/**
 * The reference distribution of a lift's strength ratio (spec 024 AC7, AC7b): per lift, sex and age
 * band, the ratio (estimated 1RM / body weight) at each percentile point. Anchor lifts come from
 * published norms; a derived lift stores its anchor, its ratio to it and the anchor's table times that
 * ratio. Imported by `import:strength`, never migrated.
 * RLS: aggregates only, no user ids: readable by every signed-in user; only the importer writes.
 */
export const strengthReferences = pgTable(
  'strength_references',
  {
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    sex: sexEnum('sex').notNull(),
    ageBand: text('age_band').$type<AgeBand>().notNull(),
    quantiles: jsonb('quantiles').$type<Quantiles>().notNull(),
    source: text('source')
      .notNull()
      .references(() => knowledgeSources.id),
    version: text('version').notNull(),
    anchorExerciseId: uuid('anchor_exercise_id').references(() => exercises.id, {
      onDelete: 'cascade',
    }),
    ratio: numeric('ratio', { precision: 4, scale: 3, mode: 'number' }),
    approximate: boolean('approximate').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.exerciseId, t.sex, t.ageBand] }),
    check('strength_references_sex', sql`${t.sex} <> 'other'`),
    check(
      'strength_references_age_band',
      sql`${t.ageBand} in ('18-29', '30-39', '40-49', '50-59', '60+')`,
    ),
    // A derived lift has both its anchor and its ratio (STRENGTH_LIMITS.derivedRatioMin/Max); an anchor
    // has neither.
    check(
      'strength_references_derived',
      sql`(${t.anchorExerciseId} is null and ${t.ratio} is null) or (${t.anchorExerciseId} is not null and ${t.ratio} between 0.05 and 2.5)`,
    ),
    pgPolicy('strength_references_select_all', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
);

/**
 * The app's distribution of a lift's strength ratio by sex (spec 024 AC8, AC14): how many eligible
 * users and the quantiles of their ratios, recomputed by apps/api on the first read after 24 hours.
 * `quantiles` is null below 50 users and stops at the 5th and the 95th percentiles below 200.
 * RLS: aggregates only, no user ids: readable by every signed-in user; only apps/api writes.
 */
export const strengthCohorts = pgTable(
  'strength_cohorts',
  {
    exerciseId: uuid('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    sex: sexEnum('sex').notNull(),
    n: integer('n').notNull(),
    quantiles: jsonb('quantiles').$type<Quantiles>(),
    /** True only in dev, with `STRENGTH_COHORT_SYNTHETIC=include` (AC16). */
    includesSynthetic: boolean('includes_synthetic').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.exerciseId, t.sex] }),
    check('strength_cohorts_sex', sql`${t.sex} <> 'other'`),
    check('strength_cohorts_n', sql`${t.n} >= 0`),
    // STRENGTH_LIMITS.cohortMin in @pt/contracts: no table below 50 users (AC14).
    check('strength_cohorts_min', sql`${t.n} >= 50 or ${t.quantiles} is null`),
    pgPolicy('strength_cohorts_select_all', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
);
