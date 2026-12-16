import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { communityStatusEnum, mealTypeEnum, reportReasonEnum, reportResolutionEnum } from './enums';
import { dishes } from './dishes';
import { foods } from './food';
import { profiles } from './profiles';

/**
 * A recipe of a user (spec 020) published in the community (spec 026): the texts the community shows
 * on top of the recipe and its moderation state. The recipe itself, its values and its ingredients
 * stay on `foods` and `recipe_ingredients`, so an edit follows for everyone (AC4). Withdrawing keeps the
 * row with `withdrawn_at` (decision D14), so a recipe in review or removed cannot leave its state by
 * being withdrawn and published again. Ratings, saves and open reports are counted when read (D4).
 * RLS: a visible recipe (published, not withdrawn) is readable by every signed-in user, and its author
 * reads their own; the policy never reads `foods`, whose policy reads this table. Every write goes
 * through apps/api.
 */
export const publishedRecipes = pgTable(
  'published_recipes',
  {
    foodId: uuid('food_id')
      .primaryKey()
      .references(() => foods.id, { onDelete: 'cascade' }),
    /** The recipe's owner, kept here so the policy does not read `foods`. */
    authorId: uuid('author_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    description: text('description'),
    steps: text('steps'),
    mealTypes: mealTypeEnum('meal_types')
      .array()
      .notNull()
      .default(sql`'{}'::meal_type[]`),
    /** `vegetarian` or `vegan`, declared by the author and checked against the ingredients. */
    declaredDiet: text('declared_diet'),
    /** Minutes, optional (decision D1). */
    prepMinutes: smallint('prep_minutes'),
    status: communityStatusEnum('status').notNull().default('published'),
    /** The moderator's reason, shown to the author (AC13). */
    removedReason: text('removed_reason'),
    /** When the moderator removed it: publishing again needs a change after it (D7). */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    /** Withdrawn by its author (AC3): hidden from the community, its state kept (D14). */
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    /** The last time it was published: the "Más recientes" order and the daily limit. */
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('published_recipes_status_published_idx').on(t.status, t.publishedAt),
    index('published_recipes_author_idx').on(t.authorId, t.publishedAt),
    // COMMUNITY_LIMITS in @pt/contracts.
    check(
      'published_recipes_texts',
      sql`(${t.description} is null or char_length(${t.description}) <= 500) and (${t.steps} is null or char_length(${t.steps}) <= 2000)`,
    ),
    check(
      'published_recipes_declared_diet',
      sql`${t.declaredDiet} is null or ${t.declaredDiet} in ('vegetarian', 'vegan')`,
    ),
    check(
      'published_recipes_prep_minutes',
      sql`${t.prepMinutes} is null or ${t.prepMinutes} between 1 and 240`,
    ),
    check(
      'published_recipes_removed',
      sql`(${t.status} = 'removed') = (${t.removedAt} is not null and ${t.removedReason} is not null)`,
    ),
    pgPolicy('published_recipes_select_visible', {
      for: 'select',
      to: authenticatedRole,
      using: sql`(${t.status} = 'published' and ${t.withdrawnAt} is null) or ${t.authorId} = ${authUid}`,
    }),
  ],
);

/**
 * Stars of a community recipe or a dish of the app (spec 026 AC9): one per user and recipe or dish,
 * changeable and removable. RLS: users may only read their own rows; every write goes through apps/api.
 */
export const recipeRatings = pgTable(
  'recipe_ratings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    foodId: uuid('food_id').references(() => foods.id, { onDelete: 'cascade' }),
    dishId: uuid('dish_id').references(() => dishes.id, { onDelete: 'cascade' }),
    stars: smallint('stars').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('recipe_ratings_user_food_key').on(t.userId, t.foodId),
    uniqueIndex('recipe_ratings_user_dish_key').on(t.userId, t.dishId),
    index('recipe_ratings_food_idx')
      .on(t.foodId)
      .where(sql`${t.foodId} is not null`),
    index('recipe_ratings_dish_idx')
      .on(t.dishId)
      .where(sql`${t.dishId} is not null`),
    // The daily limit counts the ratings given or changed in the last 24 hours.
    index('recipe_ratings_user_updated_idx').on(t.userId, t.updatedAt),
    check('recipe_ratings_target', sql`num_nonnulls(${t.foodId}, ${t.dishId}) = 1`),
    check('recipe_ratings_stars', sql`${t.stars} between 1 and 5`),
    pgPolicy('recipe_ratings_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);

/**
 * Reports of a community recipe (spec 026 AC11–AC13): one per user and recipe; three open ones from
 * different users send it to review. The review script closes them. RLS: users may only read their own
 * reports; every write goes through apps/api.
 */
export const recipeReports = pgTable(
  'recipe_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    reason: reportReasonEnum('reason').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolution: reportResolutionEnum('resolution'),
  },
  (t) => [
    uniqueIndex('recipe_reports_reporter_food_key').on(t.reporterId, t.foodId),
    index('recipe_reports_open_idx')
      .on(t.foodId)
      .where(sql`${t.resolvedAt} is null`),
    index('recipe_reports_reporter_created_idx').on(t.reporterId, t.createdAt),
    check('recipe_reports_note', sql`${t.note} is null or char_length(${t.note}) <= 300`),
    check('recipe_reports_resolved', sql`(${t.resolvedAt} is null) = (${t.resolution} is null)`),
    pgPolicy('recipe_reports_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.reporterId} = ${authUid}`,
    }),
  ],
);
