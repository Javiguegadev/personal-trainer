import { DishDietSchema, EU_ALLERGENS } from '@pt/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgPolicy,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole } from 'drizzle-orm/supabase';
import { dishVariantEnum, mealTypeEnum } from './enums';
import { foods, knowledgeSources } from './food';

const DIETS = sql.raw(`array[${DishDietSchema.options.map((d) => `'${d}'`).join(', ')}]::text[]`);
const ALLERGENS = sql.raw(`array[${EU_ALLERGENS.map((a) => `'${a}'`).join(', ')}]::text[]`);

/**
 * The dish catalog (spec 025 part a): our own dishes, written for the app and imported from the dish
 * CSVs by `import:dishes`. Public catalog: any signed-in user may read it; only the importer writes it.
 */
export const dishes = pgTable(
  'dishes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Stable key from the CSV (`pollo-al-curry`). */
    key: text('key').notNull().unique(),
    nameEs: text('name_es').notNull(),
    nameEn: text('name_en').notNull(),
    /** Short steps, in order. */
    stepsEs: text('steps_es').array().notNull(),
    stepsEn: text('steps_en').array().notNull(),
    /** The meals it suits. */
    mealTypes: mealTypeEnum('meal_types').array().notNull(),
    /** `DishDietSchema` values, checked against the ingredients' origins (AC1). */
    diets: text('diets').array().notNull(),
    /** The 14 EU allergens as Open Food Facts tags, traces included; checked by AC1. */
    allergens: text('allergens')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    prepMinutes: smallint('prep_minutes').notNull(),
    /** Not advised in pregnancy (AESAN; AC15). */
    pregnancyAvoid: boolean('pregnancy_avoid').notNull().default(false),
    source: text('source')
      .notNull()
      .references(() => knowledgeSources.id),
    /** The content version of the dish CSVs it was imported from. */
    version: text('version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('dishes_prep_minutes_range', sql`${t.prepMinutes} between 1 and 240`),
    check(
      'dishes_steps',
      sql`cardinality(${t.stepsEs}) >= 1 and cardinality(${t.stepsEs}) = cardinality(${t.stepsEn})`,
    ),
    check('dishes_meal_types', sql`cardinality(${t.mealTypes}) >= 1`),
    check('dishes_diets', sql`${t.diets} <@ ${DIETS}`),
    check('dishes_allergens', sql`${t.allergens} <@ ${ALLERGENS}`),
    pgPolicy('dishes_select_all', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
);

/**
 * The versions of a dish by goal (`balanced`, `high_protein`, `light`, `energy`): each is a `dish` food,
 * a recipe without owner whose values come from its ingredients (spec 020), so it can be searched,
 * logged and planned like any food.
 */
export const dishVariants = pgTable(
  'dish_variants',
  {
    dishId: uuid('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    variant: dishVariantEnum('variant').notNull(),
    foodId: uuid('food_id')
      .notNull()
      .unique()
      .references(() => foods.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.dishId, t.variant] }),
    pgPolicy('dish_variants_select_all', {
      for: 'select',
      to: authenticatedRole,
      using: sql`true`,
    }),
  ],
);
