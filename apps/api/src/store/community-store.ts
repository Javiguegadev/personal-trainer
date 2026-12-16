import {
  DeclaredDietSchema,
  type CommunityExport,
  type DeclaredDiet,
  type RecipeIngredient,
} from '@pt/contracts';
import {
  and,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  schema,
  sql,
  type Db,
  type SQL,
} from '@pt/db';
import type {
  CommunityRecord,
  RatingTarget,
  RatingTotals,
  Store,
  StoredPublication,
} from '../deps';
import { loadFoods, toRecipeIngredient } from './food-store';

const {
  favouriteFoods,
  foods,
  profiles,
  publishedRecipes,
  recipeIngredients,
  recipeRatings,
  recipeReports,
} = schema;

type Reader = Pick<Db, 'select'>;

/** The stars of the rows of a query, 0 without rows. */
const starsSum = sql<number>`coalesce(sum(${recipeRatings.stars}), 0)`.mapWith(Number);
type PublicationRow = typeof publishedRecipes.$inferSelect;

const UNIQUE_VIOLATION = '23505';

/** Whether an error is Postgres' unique violation (Drizzle wraps the driver's error in `cause`). */
function isUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (code === UNIQUE_VIOLATION) return true;
    current = cause;
  }
  return false;
}

const isDeclaredDiet = (value: string | null): value is DeclaredDiet =>
  DeclaredDietSchema.safeParse(value).success;

function toPublication(row: PublicationRow): StoredPublication {
  return {
    foodId: row.foodId,
    description: row.description,
    steps: row.steps,
    mealTypes: row.mealTypes,
    // The table's check holds it to the contract's values.
    declaredDiet: isDeclaredDiet(row.declaredDiet) ? row.declaredDiet : null,
    prepMinutes: row.prepMinutes,
    status: row.status,
    removedReason: row.removedReason,
    removedAt: row.removedAt,
    withdrawnAt: row.withdrawnAt,
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
  };
}

/** Visible in the community (AC3, AC12): published and not withdrawn. */
const visible = and(eq(publishedRecipes.status, 'published'), isNull(publishedRecipes.withdrawnAt));

const targetWhere = (target: RatingTarget): SQL =>
  'foodId' in target
    ? eq(recipeRatings.foodId, target.foodId)
    : eq(recipeRatings.dishId, target.dishId);

/** Rating sums and counts of these recipes, by food id (D4). */
async function ratingTotals(db: Reader, foodIds: readonly string[]) {
  const totals = new Map<string, RatingTotals>();
  if (foodIds.length === 0) return totals;
  const rows = await db
    .select({ foodId: recipeRatings.foodId, sum: starsSum, n: count() })
    .from(recipeRatings)
    .where(inArray(recipeRatings.foodId, [...foodIds]))
    .groupBy(recipeRatings.foodId);
  for (const row of rows) {
    if (row.foodId) totals.set(row.foodId, { sum: Number(row.sum ?? 0), count: row.n });
  }
  return totals;
}

async function saveCounts(db: Reader, foodIds: readonly string[]) {
  const counts = new Map<string, number>();
  if (foodIds.length === 0) return counts;
  const rows = await db
    .select({ foodId: favouriteFoods.foodId, n: count() })
    .from(favouriteFoods)
    .where(inArray(favouriteFoods.foodId, [...foodIds]))
    .groupBy(favouriteFoods.foodId);
  for (const row of rows) counts.set(row.foodId, row.n);
  return counts;
}

/** Community recipes (spec 026), on Drizzle. Every count is read from its rows (D4). */
export function createCommunityStore(
  db: Db,
): Pick<
  Store,
  | 'getAlias'
  | 'setAlias'
  | 'getPublication'
  | 'savePublication'
  | 'withdrawPublication'
  | 'countPublicationsSince'
  | 'listCommunityRecipes'
  | 'listDishRatings'
  | 'countSaves'
  | 'getRatingTotals'
  | 'listUserRatings'
  | 'setRating'
  | 'countRatingsSince'
  | 'listReportedFoodIds'
  | 'countReportsSince'
  | 'addReport'
  | 'getBasedOnAlias'
> {
  return {
    async getAlias(userId) {
      const [row] = await db
        .select({ alias: profiles.publicAlias, changedAt: profiles.aliasChangedAt })
        .from(profiles)
        .where(eq(profiles.id, userId));
      return { alias: row?.alias ?? null, changedAt: row?.changedAt ?? null };
    },

    async setAlias(userId, alias, key, at) {
      const [taken] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.publicAliasKey, key), ne(profiles.id, userId)));
      if (taken) return false;
      try {
        await db
          .update(profiles)
          .set({ publicAlias: alias, publicAliasKey: key, aliasChangedAt: at })
          .where(eq(profiles.id, userId));
        return true;
      } catch (error) {
        // Two users asked for the same alias at once: the unique key keeps one.
        if (isUniqueViolation(error)) return false;
        throw error;
      }
    },

    async getPublication(userId, foodId) {
      const [row] = await db
        .select()
        .from(publishedRecipes)
        .where(and(eq(publishedRecipes.foodId, foodId), eq(publishedRecipes.authorId, userId)));
      return row ? toPublication(row) : null;
    },

    async savePublication(userId, foodId, write, at) {
      const [recipe] = await db
        .select({ id: foods.id })
        .from(foods)
        .where(and(eq(foods.id, foodId), eq(foods.ownerId, userId), eq(foods.origin, 'recipe')));
      if (!recipe) return null;
      const values = { ...write, updatedAt: at };
      const [row] = await db
        .insert(publishedRecipes)
        .values({ foodId, authorId: userId, ...values })
        .onConflictDoUpdate({ target: publishedRecipes.foodId, set: values })
        .returning();
      return row ? toPublication(row) : null;
    },

    async withdrawPublication(userId, foodId, at) {
      const rows = await db
        .update(publishedRecipes)
        .set({ withdrawnAt: at, updatedAt: at })
        .where(
          and(
            eq(publishedRecipes.foodId, foodId),
            eq(publishedRecipes.authorId, userId),
            isNull(publishedRecipes.withdrawnAt),
          ),
        )
        .returning({ foodId: publishedRecipes.foodId });
      return rows.length > 0;
    },

    async countPublicationsSince(userId, since) {
      const [row] = await db
        .select({ n: count() })
        .from(publishedRecipes)
        .where(
          and(eq(publishedRecipes.authorId, userId), gte(publishedRecipes.publishedAt, since)),
        );
      return row?.n ?? 0;
    },

    async listCommunityRecipes(query) {
      const where =
        'visible' in query
          ? visible
          : query.foodIds.length > 0
            ? inArray(publishedRecipes.foodId, [...query.foodIds])
            : undefined;
      if (!where) return [];
      const rows = await db
        .select({
          publication: publishedRecipes,
          alias: profiles.publicAlias,
          updatedAt: foods.updatedAt,
        })
        .from(publishedRecipes)
        .innerJoin(profiles, eq(profiles.id, publishedRecipes.authorId))
        .innerJoin(foods, eq(foods.id, publishedRecipes.foodId))
        .where(where);
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.publication.foodId);
      const [recipeFoods, ingredientRows, ratings, saves] = await Promise.all([
        loadFoods(db, inArray(foods.id, ids)),
        db
          .select()
          .from(recipeIngredients)
          .where(inArray(recipeIngredients.recipeId, ids))
          .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.sort)),
        ratingTotals(db, ids),
        saveCounts(db, ids),
      ]);
      const foodById = new Map(recipeFoods.map((f) => [f.id, f]));
      const ingredients = new Map<string, RecipeIngredient[]>();
      for (const row of ingredientRows) {
        const list = ingredients.get(row.recipeId) ?? [];
        list.push(toRecipeIngredient(row));
        ingredients.set(row.recipeId, list);
      }
      return rows.flatMap((row): CommunityRecord[] => {
        const id = row.publication.foodId;
        const food = foodById.get(id);
        if (!food) return [];
        return [
          {
            publication: toPublication(row.publication),
            authorId: row.publication.authorId,
            alias: row.alias,
            recipe: { food, ingredients: ingredients.get(id) ?? [], updatedAt: row.updatedAt },
            rating: ratings.get(id) ?? { sum: 0, count: 0 },
            saveCount: saves.get(id) ?? 0,
          },
        ];
      });
    },

    async listDishRatings() {
      const rows = await db
        .select({ dishId: recipeRatings.dishId, sum: starsSum, n: count() })
        .from(recipeRatings)
        .where(isNotNull(recipeRatings.dishId))
        .groupBy(recipeRatings.dishId);
      const totals = new Map<string, RatingTotals>();
      for (const row of rows) {
        if (row.dishId) totals.set(row.dishId, { sum: Number(row.sum ?? 0), count: row.n });
      }
      return totals;
    },

    countSaves: (foodIds) => saveCounts(db, foodIds),

    async getRatingTotals(target) {
      const [row] = await db
        .select({ sum: starsSum, n: count() })
        .from(recipeRatings)
        .where(targetWhere(target));
      return { sum: Number(row?.sum ?? 0), count: row?.n ?? 0 };
    },

    async listUserRatings(userId) {
      return db
        .select({
          foodId: recipeRatings.foodId,
          dishId: recipeRatings.dishId,
          stars: recipeRatings.stars,
        })
        .from(recipeRatings)
        .where(eq(recipeRatings.userId, userId));
    },

    async setRating(userId, target, stars, at) {
      if (stars === null) {
        await db
          .delete(recipeRatings)
          .where(and(eq(recipeRatings.userId, userId), targetWhere(target)));
        return;
      }
      const subject =
        'foodId' in target
          ? { foodId: target.foodId, dishId: null }
          : { foodId: null, dishId: target.dishId };
      await db
        .insert(recipeRatings)
        .values({ userId, ...subject, stars, updatedAt: at })
        .onConflictDoUpdate({
          target:
            'foodId' in target
              ? [recipeRatings.userId, recipeRatings.foodId]
              : [recipeRatings.userId, recipeRatings.dishId],
          set: { stars, updatedAt: at },
        });
    },

    async countRatingsSince(userId, since) {
      const [row] = await db
        .select({ n: count() })
        .from(recipeRatings)
        .where(and(eq(recipeRatings.userId, userId), gte(recipeRatings.updatedAt, since)));
      return row?.n ?? 0;
    },

    async listReportedFoodIds(userId) {
      const rows = await db
        .select({ foodId: recipeReports.foodId })
        .from(recipeReports)
        .where(eq(recipeReports.reporterId, userId));
      return rows.map((r) => r.foodId);
    },

    async countReportsSince(userId, since) {
      const [row] = await db
        .select({ n: count() })
        .from(recipeReports)
        .where(and(eq(recipeReports.reporterId, userId), gte(recipeReports.createdAt, since)));
      return row?.n ?? 0;
    },

    async addReport(userId, foodId, report, at, decide) {
      return db.transaction(async (tx) => {
        const inserted = await tx
          .insert(recipeReports)
          .values({
            reporterId: userId,
            foodId,
            reason: report.reason,
            note: report.note,
            createdAt: at,
          })
          .onConflictDoNothing()
          .returning({ id: recipeReports.id });
        if (inserted.length === 0) return 'duplicate' as const;
        // The row is locked so two reports at once count each other (AC12).
        const [current] = await tx
          .select({ status: publishedRecipes.status })
          .from(publishedRecipes)
          .where(eq(publishedRecipes.foodId, foodId))
          .for('update');
        if (!current) return 'added' as const;
        const [open] = await tx
          .select({ n: count() })
          .from(recipeReports)
          .where(and(eq(recipeReports.foodId, foodId), isNull(recipeReports.resolvedAt)));
        const status = decide(current.status, open?.n ?? 0);
        if (status !== current.status) {
          await tx
            .update(publishedRecipes)
            .set({ status, updatedAt: at })
            .where(eq(publishedRecipes.foodId, foodId));
        }
        return 'added' as const;
      });
    },

    async getBasedOnAlias(userId, recipeId) {
      const [row] = await db
        .select({ alias: profiles.publicAlias })
        .from(foods)
        .innerJoin(publishedRecipes, eq(publishedRecipes.foodId, foods.basedOnRecipeId))
        .innerJoin(profiles, eq(profiles.id, publishedRecipes.authorId))
        .where(and(eq(foods.id, recipeId), eq(foods.ownerId, userId)));
      return row?.alias ?? null;
    },
  };
}

/** The community part of the export (AC16): the alias, the publications, ratings and reports. */
export async function exportCommunity(db: Reader, userId: string): Promise<CommunityExport> {
  const [[profile], publications, ratings, reports] = await Promise.all([
    db
      .select({ alias: profiles.publicAlias, changedAt: profiles.aliasChangedAt })
      .from(profiles)
      .where(eq(profiles.id, userId)),
    db
      .select()
      .from(publishedRecipes)
      .where(eq(publishedRecipes.authorId, userId))
      .orderBy(asc(publishedRecipes.publishedAt)),
    db
      .select()
      .from(recipeRatings)
      .where(eq(recipeRatings.userId, userId))
      .orderBy(asc(recipeRatings.updatedAt)),
    db
      .select()
      .from(recipeReports)
      .where(eq(recipeReports.reporterId, userId))
      .orderBy(asc(recipeReports.createdAt)),
  ]);
  return {
    alias: profile?.alias ?? null,
    aliasChangedAt: profile?.changedAt?.toISOString() ?? null,
    publications: publications.map((row) => {
      const p = toPublication(row);
      return {
        recipeId: p.foodId,
        status: p.status,
        removedReason: p.removedReason,
        description: p.description,
        steps: p.steps,
        mealTypes: p.mealTypes,
        declaredDiet: p.declaredDiet,
        prepMinutes: p.prepMinutes,
        publishedAt: p.publishedAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
        withdrawnAt: p.withdrawnAt?.toISOString() ?? null,
      };
    }),
    ratings: ratings.map((r) => ({
      foodId: r.foodId,
      dishId: r.dishId,
      stars: r.stars,
      updatedAt: r.updatedAt.toISOString(),
    })),
    reports: reports.map((r) => ({
      foodId: r.foodId,
      reason: r.reason,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      resolution: r.resolution,
    })),
  };
}
