import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  numeric,
  smallint,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
  date,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid, authUsers } from 'drizzle-orm/supabase';
import { dietTypeEnum, goalEnum, localeEnum, sexEnum, unitsEnum } from './enums';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/**
 * One row per user (spec 001). `id` = auth.users.id; deleting the auth user cascades everywhere.
 * RLS: users may only read their own row; every write goes through apps/api.
 */
export const profiles = pgTable(
  'profiles',
  {
    id: uuid('id')
      .primaryKey()
      .references(() => authUsers.id, { onDelete: 'cascade' }),
    sex: sexEnum('sex').notNull(),
    birthDate: date('birth_date', { mode: 'string' }).notNull(),
    heightCm: numeric('height_cm', { precision: 5, scale: 1, mode: 'number' }).notNull(),
    weightKg: numeric('weight_kg', { precision: 5, scale: 2, mode: 'number' }).notNull(),
    targetWeightKg: numeric('target_weight_kg', { precision: 5, scale: 2, mode: 'number' }),
    /** The goal applied after safety rules. */
    goal: goalEnum('goal').notNull(),
    /** The goal the user asked for. */
    requestedGoal: goalEnum('requested_goal').notNull(),
    safetyFlags: text('safety_flags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    injuries: text('injuries'),
    units: unitsEnum('units').notNull().default('metric'),
    locale: localeEnum('locale').notNull().default('es'),
    onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
    /**
     * The weekly reviews' accepted corrections of the energy estimate, in kcal per day (spec 014). Read
     * by `targets-v4`; written only by a review decision or "Volver al cálculo inicial".
     */
    energyCalibrationKcal: smallint('energy_calibration_kcal').notNull().default(0),
    /**
     * When the calibration last changed ("Aplicar" or "Volver al cálculo inicial"): the review proposes
     * nothing until both weeks it compares start after it (spec 014 AC5b). Null: never changed.
     */
    energyCalibratedAt: timestamp('energy_calibrated_at', { withTimezone: true }),
    /** The user's own daily water target in ml (spec 023 AC3); null means the computed one. */
    waterTargetMl: smallint('water_target_ml'),
    /** "Comparaciones con otros usuarios" (spec 024 AC13): off, the user leaves the next cohort. */
    compareStrength: boolean('compare_strength').notNull().default(true),
    /** The group a user with sex `other` is compared with (spec 024 D5); null until chosen. */
    strengthGroup: sexEnum('strength_group'),
    /** "Usar lo que recuerdo" (spec 032 AC12): off, no prompt reads a memory and none is proposed. */
    memoryEnabled: boolean('memory_enabled').notNull().default(true),
    /** "Retos y logros" (spec 036 AC17): off, nothing is shown and no week is computed. */
    challengesEnabled: boolean('challenges_enabled').notNull().default(true),
    /** "Guardar la foto con la comida" (spec 043 AC1, AC11): off until the user turns it on. */
    keepMealPhotos: boolean('keep_meal_photos').notNull().default(false),
    /** A synthetic user of the dev seed (spec 024 AC16); never in production. */
    synthetic: boolean('synthetic').notNull().default(false),
    /** The public alias of the community (spec 026 AC1): never the real name or the email. */
    publicAlias: text('public_alias'),
    /** The alias without case or accents (`aliasKey` of @pt/core): unique (decision D5). */
    publicAliasKey: text('public_alias_key').unique('profiles_public_alias_key_key'),
    /** When the alias last changed: once every 30 days (Assumptions). */
    aliasChangedAt: timestamp('alias_changed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check('profiles_height_cm_range', sql`${t.heightCm} between 120 and 230`),
    check('profiles_weight_kg_range', sql`${t.weightKg} between 30 and 300`),
    check(
      'profiles_target_weight_kg_range',
      sql`${t.targetWeightKg} is null or ${t.targetWeightKg} between 30 and 300`,
    ),
    // REVIEW_RULES.calibrationMaxKcal in @pt/contracts.
    check(
      'profiles_energy_calibration_range',
      sql`${t.energyCalibrationKcal} between -300 and 300`,
    ),
    // WATER_LIMITS.ownTargetMinMl and ownTargetMaxMl in @pt/contracts.
    check(
      'profiles_water_target_ml_range',
      sql`${t.waterTargetMl} is null or ${t.waterTargetMl} between 500 and 5000`,
    ),
    check(
      'profiles_public_alias',
      sql`(${t.publicAlias} is null) = (${t.publicAliasKey} is null) and (${t.publicAlias} is null or char_length(${t.publicAlias}) between 3 and 24)`,
    ),
    check(
      'profiles_strength_group',
      sql`${t.strengthGroup} is null or ${t.strengthGroup} <> 'other'`,
    ),
    pgPolicy('profiles_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.id} = ${authUid}`,
    }),
  ],
);

export const dietaryPrefs = pgTable(
  'dietary_prefs',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    dietType: dietTypeEnum('diet_type').notNull(),
    allergies: text('allergies')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    dislikes: text('dislikes')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    restrictions: text('restrictions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (t) => [
    pgPolicy('dietary_prefs_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
