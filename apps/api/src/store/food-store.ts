import type { MealItem, RecipeIngredient } from '@pt/contracts';
import { USER_FOOD_SOURCE } from '@pt/core';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  isNotNull,
  lte,
  ne,
  notInArray,
  or,
  schema,
  sql,
  type Db,
  type SQL,
} from '@pt/db';
import type { BarcodeMissReason, CatalogFood, RecipeWrite, Store } from '../deps';
import { toFood } from '../services/foods';
import { followMeal, type MealOf } from './meal-photo-store';

const {
  barcodeMisses,
  favouriteFoods,
  foodServings,
  foods,
  knowledgeSources,
  mealItems,
  profiles,
  publishedRecipes,
  recipeIngredients,
} = schema;

type MealItemRow = typeof mealItems.$inferSelect;
type FoodRow = typeof foods.$inferSelect;
type ServingRow = typeof foodServings.$inferSelect;
type IngredientRow = typeof recipeIngredients.$inferSelect;

/** `knowledge_sources.id` of the products read from Open Food Facts. */
const OFF_SOURCE = 'open-food-facts';

function toMealItem(row: MealItemRow): MealItem {
  return {
    id: row.id,
    localDate: row.localDate,
    mealType: row.mealType,
    foodId: row.foodId,
    servingId: row.servingId,
    servings: row.servings,
    servingLabel: row.servingLabel,
    grams: row.grams,
    unit: row.quantityUnit,
    label: row.label,
    nutrients: {
      kcal: row.kcal,
      proteinG: row.proteinG,
      carbsG: row.carbsG,
      fatG: row.fatG,
      fiberG: row.fiberG,
    },
    inputMethod: row.inputMethod,
    plannedItemId: row.plannedItemId,
    recordedAt: row.recordedAt.toISOString(),
  };
}

export function toRecipeIngredient(row: IngredientRow): RecipeIngredient {
  return {
    id: row.id,
    foodId: row.foodId,
    servingId: row.servingId,
    servings: row.servings,
    servingLabel: row.servingLabel,
    quantity: row.quantity,
    unit: row.quantityUnit,
    label: row.label,
    nutrients: {
      kcal: row.kcal,
      proteinG: row.proteinG,
      carbsG: row.carbsG,
      fatG: row.fatG,
      fiberG: row.fiberG,
    },
  };
}

function toCatalogFood(row: FoodRow, servings: ServingRow[], ingredients: number): CatalogFood {
  return {
    id: row.id,
    key: row.key,
    source: row.source,
    nameEs: row.nameEs,
    nameEn: row.nameEn,
    synonymsEs: row.synonymsEs,
    popularity: row.popularity,
    per100g: {
      kcal: row.kcal100g,
      proteinG: row.proteinG100g,
      carbsG: row.carbsG100g,
      fatG: row.fatG100g,
      fiberG: row.fiberG100g,
    },
    servings: servings.map((s) => ({
      id: s.id,
      labelEs: s.labelEs,
      labelEn: s.labelEn,
      grams: s.grams,
    })),
    origin: row.origin,
    unit: row.quantityUnit,
    brand: row.brand,
    barcode: row.barcode,
    ownerId: row.ownerId,
    allergens: row.allergens,
    traces: row.traces,
    fetchedAt: row.fetchedAt?.toISOString() ?? null,
    density: row.densityGMl,
    containsAlcohol: row.containsAlcohol,
    dietOrigin: row.dietOrigin,
    allergensCurated: row.allergensCurated,
    recipe:
      (row.origin === 'recipe' || row.origin === 'dish') && row.recipeServings !== null
        ? { servings: row.recipeServings, total: row.recipeTotal, ingredients }
        : null,
  };
}

/** The `foods` row of a recipe (spec 020): an own food whose values come from its ingredients. */
function recipeRow(userId: string, id: string, recipe: RecipeWrite) {
  return {
    key: `user-${id}`,
    source: USER_FOOD_SOURCE,
    sourceId: id,
    nameEs: recipe.name,
    nameEn: recipe.name,
    kcal100g: recipe.per100g.kcal,
    proteinG100g: recipe.per100g.proteinG,
    carbsG100g: recipe.per100g.carbsG,
    fatG100g: recipe.per100g.fatG,
    fiberG100g: recipe.per100g.fiberG,
    origin: 'recipe' as const,
    quantityUnit: recipe.unit,
    brand: null,
    barcode: null,
    ownerId: userId,
    recipeServings: recipe.recipeServings,
    recipeTotal: recipe.recipeTotal,
  };
}

function ingredientRow(ingredient: RecipeIngredient, sort: number) {
  return {
    foodId: ingredient.foodId,
    servingId: ingredient.servingId,
    servings: ingredient.servings,
    servingLabel: ingredient.servingLabel,
    quantity: ingredient.quantity,
    quantityUnit: ingredient.unit,
    label: ingredient.label,
    kcal: ingredient.nutrients.kcal,
    proteinG: ingredient.nutrients.proteinG,
    carbsG: ingredient.nutrients.carbsG,
    fatG: ingredient.nutrients.fatG,
    fiberG: ingredient.nutrients.fiberG,
    sort,
  };
}

const live = (userId: string) => and(eq(mealItems.userId, userId), isNull(mealItems.deletedAt));

/**
 * What a user may read: everything without an owner, their own foods (spec 006 AC13), and the recipes
 * published in the community (spec 026: published, not withdrawn).
 */
const visibleTo = (userId: string) =>
  or(
    isNull(foods.ownerId),
    eq(foods.ownerId, userId),
    sql`exists (select 1 from ${publishedRecipes} p where p.food_id = ${foods.id} and p.status = 'published' and p.withdrawn_at is null)`,
  );

type FoodStore = Pick<
  Store,
  | 'listCatalog'
  | 'listKnowledgeSources'
  | 'listMealItems'
  | 'countMealItems'
  | 'upsertMealItem'
  | 'deleteMealItem'
  | 'listRecentFoodItems'
  | 'listFavouriteFoodIds'
  | 'setFavouriteFood'
  | 'getFoods'
  | 'findFoodsByBarcode'
  | 'saveProduct'
  | 'getBarcodeMiss'
  | 'recordBarcodeMiss'
  | 'listCustomFoods'
  | 'upsertCustomFood'
  | 'deleteCustomFood'
  | 'listLoggedProducts'
  | 'getRecipe'
  | 'upsertRecipe'
>;

type Reader = Pick<Db, 'select'>;

/** Foods matching `where`, each with its servings in order. Most recently changed first. */
export async function loadFoods(db: Reader, where: SQL | undefined): Promise<CatalogFood[]> {
  const [foodRows, servingRows] = await Promise.all([
    db.select().from(foods).where(where).orderBy(desc(foods.updatedAt), asc(foods.id)),
    db
      .select({ serving: foodServings })
      .from(foodServings)
      .innerJoin(foods, eq(foods.id, foodServings.foodId))
      .where(where)
      .orderBy(asc(foodServings.foodId), asc(foodServings.sort)),
  ]);
  const servingsByFood = new Map<string, ServingRow[]>();
  for (const { serving } of servingRows) {
    const list = servingsByFood.get(serving.foodId) ?? [];
    list.push(serving);
    servingsByFood.set(serving.foodId, list);
  }
  // Recipes and dishes say how many ingredients they have (spec 020 AC15); other foods have none.
  const recipeIds = foodRows
    .filter((f) => f.origin === 'recipe' || f.origin === 'dish')
    .map((f) => f.id);
  const counts = new Map<string, number>();
  if (recipeIds.length > 0) {
    const rows = await db
      .select({ recipeId: recipeIngredients.recipeId, n: count() })
      .from(recipeIngredients)
      .where(inArray(recipeIngredients.recipeId, recipeIds))
      .groupBy(recipeIngredients.recipeId);
    for (const row of rows) counts.set(row.recipeId, row.n);
  }
  return foodRows.map((f) =>
    toCatalogFood(f, servingsByFood.get(f.id) ?? [], counts.get(f.id) ?? 0),
  );
}

/** The food catalog, the food log (spec 005), scanned products and custom foods (spec 006), on Drizzle. */
export function createFoodStore(db: Db): FoodStore {
  return {
    async listCatalog() {
      // The dishes' variants are catalog recipes (spec 025 AC2): searched and logged as any food.
      return loadFoods(db, inArray(foods.origin, ['catalog', 'dish']));
    },

    async listKnowledgeSources() {
      const rows = await db.select().from(knowledgeSources).orderBy(asc(knowledgeSources.id));
      return rows.map(({ importedAt: _, ...source }) => source);
    },

    async listMealItems(userId, from, to) {
      const rows = await db
        .select()
        .from(mealItems)
        .where(and(live(userId), gte(mealItems.localDate, from), lte(mealItems.localDate, to)))
        .orderBy(asc(mealItems.localDate), asc(mealItems.recordedAt));
      return rows.map(toMealItem);
    },

    async countMealItems(userId, localDate) {
      const [row] = await db
        .select({ n: count() })
        .from(mealItems)
        .where(and(live(userId), eq(mealItems.localDate, localDate)));
      return row?.n ?? 0;
    },

    async upsertMealItem(userId, item) {
      const update = {
        localDate: item.localDate,
        mealType: item.mealType,
        foodId: item.foodId,
        servingId: item.servingId,
        servings: item.servings,
        servingLabel: item.servingLabel,
        label: item.label,
        grams: item.grams,
        quantityUnit: item.unit,
        kcal: item.nutrients.kcal,
        proteinG: item.nutrients.proteinG,
        carbsG: item.nutrients.carbsG,
        fatG: item.nutrients.fatG,
        fiberG: item.nutrients.fiberG,
        inputMethod: item.inputMethod,
        plannedItemId: item.plannedItemId,
        recordedAt: new Date(item.recordedAt),
        deletedAt: null,
      };
      const values = { id: item.id, userId, ...update };
      const own = and(eq(mealItems.id, item.id), eq(mealItems.userId, userId));
      // Deleted ones too: a later write can bring the food back in another meal.
      const stored = async (tx: Pick<Db, 'select'>) =>
        (await tx.select().from(mealItems).where(own))[0];
      const write = async (tx: Pick<Db, 'insert' | 'select'>) => {
        // AC20: the later device time wins, also against a delete; another user's id is never touched.
        await tx
          .insert(mealItems)
          .values(values)
          .onConflictDoUpdate({
            target: mealItems.id,
            set: { ...update, updatedAt: sql`now()` },
            setWhere: sql`${mealItems.userId} = ${userId} and ${mealItems.recordedAt} <= ${item.recordedAt}::timestamptz`,
          });
        const row = await stored(tx);
        return row && row.deletedAt === null ? row : null;
      };
      const moves = (row: MealItemRow | null | undefined, to: MealOf) =>
        !!row && (row.localDate !== to.localDate || row.mealType !== to.mealType);

      if (!moves(await stored(db), item)) {
        const row = await write(db);
        return row && toMealItem(row);
      }
      // The food goes to another meal, and the photos of the one it leaves may go with it (spec 043 AC9):
      // all or nothing, so a failure halfway never leaves them on an empty meal. The profile's lock, the
      // one of an upload, puts two moves at once in line: each must see the other's.
      return db.transaction(async (tx) => {
        await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        const before = await stored(tx);
        const row = await write(tx);
        if (row && before && moves(before, row)) await followMeal(tx, userId, before, row);
        return row && toMealItem(row);
      });
    },

    async deleteMealItem(userId, id, recordedAt) {
      const at = new Date(recordedAt);
      await db
        .update(mealItems)
        .set({ deletedAt: sql`now()`, recordedAt: at, updatedAt: sql`now()` })
        .where(
          and(eq(mealItems.id, id), eq(mealItems.userId, userId), lte(mealItems.recordedAt, at)),
        );
    },

    async listRecentFoodItems(userId, since, limit) {
      const rows = await db
        .selectDistinctOn([mealItems.foodId])
        .from(mealItems)
        .where(and(live(userId), isNotNull(mealItems.foodId), gte(mealItems.localDate, since)))
        .orderBy(mealItems.foodId, desc(mealItems.recordedAt));
      return rows
        .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime())
        .slice(0, limit)
        .map(toMealItem);
    },

    async listFavouriteFoodIds(userId) {
      const rows = await db
        .select({ foodId: favouriteFoods.foodId })
        .from(favouriteFoods)
        .where(eq(favouriteFoods.userId, userId))
        .orderBy(desc(favouriteFoods.createdAt));
      return rows.map((r) => r.foodId);
    },

    async setFavouriteFood(userId, foodId, favourite, at) {
      if (favourite) {
        await db
          .insert(favouriteFoods)
          .values({ userId, foodId, createdAt: at })
          .onConflictDoNothing();
      } else {
        await db
          .delete(favouriteFoods)
          .where(and(eq(favouriteFoods.userId, userId), eq(favouriteFoods.foodId, foodId)));
      }
    },

    async getFoods(userId, ids) {
      if (ids.length === 0) return [];
      return loadFoods(db, and(inArray(foods.id, [...ids]), visibleTo(userId)));
    },

    async findFoodsByBarcode(userId, barcode) {
      const rows = await loadFoods(
        db,
        and(eq(foods.barcode, barcode), or(eq(foods.ownerId, userId), eq(foods.origin, 'off'))),
      );
      return {
        own: rows.find((f) => f.ownerId === userId) ?? null,
        product: rows.find((f) => f.origin === 'off') ?? null,
      };
    },

    async saveProduct(product, at) {
      const id = await db.transaction(async (tx) => {
        const row = {
          key: `off-${product.barcode}`,
          source: OFF_SOURCE,
          sourceId: product.barcode,
          nameEs: product.name,
          nameEn: product.name,
          kcal100g: product.per100g.kcal,
          proteinG100g: product.per100g.proteinG,
          carbsG100g: product.per100g.carbsG,
          fatG100g: product.per100g.fatG,
          fiberG100g: product.per100g.fiberG,
          origin: 'off' as const,
          quantityUnit: product.unit,
          brand: product.brand,
          barcode: product.barcode,
          allergens: product.allergens,
          traces: product.traces,
          containsAlcohol: product.containsAlcohol,
          fetchedAt: at,
        };
        const [food] = await tx
          .insert(foods)
          .values(row)
          .onConflictDoUpdate({ target: foods.key, set: { ...row, updatedAt: sql`now()` } })
          .returning({ id: foods.id });
        const foodId = food!.id;
        // Servings keep their ids by position, as in the catalog importer: logged items point to them.
        const existing = await tx
          .select({ id: foodServings.id, sort: foodServings.sort })
          .from(foodServings)
          .where(eq(foodServings.foodId, foodId));
        for (const [sort, serving] of product.servings.entries()) {
          const current = existing.find((s) => s.sort === sort);
          if (current) {
            await tx.update(foodServings).set(serving).where(eq(foodServings.id, current.id));
          } else {
            await tx.insert(foodServings).values({ ...serving, foodId, sort });
          }
        }
        await tx
          .delete(foodServings)
          .where(
            and(
              eq(foodServings.foodId, foodId),
              gt(foodServings.sort, product.servings.length - 1),
            ),
          );
        await tx.delete(barcodeMisses).where(eq(barcodeMisses.barcode, product.barcode));
        return foodId;
      });
      const [saved] = await loadFoods(db, eq(foods.id, id));
      return saved!;
    },

    async getBarcodeMiss(barcode, since) {
      const [row] = await db
        .select({ reason: barcodeMisses.reason })
        .from(barcodeMisses)
        .where(and(eq(barcodeMisses.barcode, barcode), gt(barcodeMisses.checkedAt, since)));
      return row ? (row.reason as BarcodeMissReason) : null;
    },

    async recordBarcodeMiss(barcode, reason, at) {
      await db
        .insert(barcodeMisses)
        .values({ barcode, reason, checkedAt: at })
        .onConflictDoUpdate({ target: barcodeMisses.barcode, set: { reason, checkedAt: at } });
    },

    async listCustomFoods(userId) {
      return loadFoods(db, eq(foods.ownerId, userId));
    },

    async upsertCustomFood(userId, id, food, at) {
      const outcome = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ ownerId: foods.ownerId, origin: foods.origin })
          .from(foods)
          .where(eq(foods.id, id));
        // A recipe is written by `upsertRecipe` only (spec 020): its values come from its ingredients.
        if (existing && (existing.ownerId !== userId || existing.origin === 'recipe')) {
          return 'not_owner' as const;
        }
        if (food.barcode !== null) {
          const [other] = await tx
            .select({ id: foods.id })
            .from(foods)
            .where(
              and(eq(foods.ownerId, userId), eq(foods.barcode, food.barcode), ne(foods.id, id)),
            );
          if (other) return 'barcode_taken' as const;
        }
        const row = {
          key: `user-${id}`,
          source: USER_FOOD_SOURCE,
          sourceId: id,
          nameEs: food.name,
          nameEn: food.name,
          kcal100g: food.per100g.kcal,
          proteinG100g: food.per100g.proteinG,
          carbsG100g: food.per100g.carbsG,
          fatG100g: food.per100g.fatG,
          fiberG100g: food.per100g.fiberG,
          origin: food.origin,
          quantityUnit: food.unit,
          brand: food.brand,
          barcode: food.barcode,
          ownerId: userId,
          // Only a drink in ml can be alcoholic (spec 023).
          containsAlcohol: food.unit === 'ml' && food.containsAlcohol === true,
        };
        await tx
          .insert(foods)
          .values({ id, ...row, createdAt: at, updatedAt: at })
          .onConflictDoUpdate({ target: foods.id, set: { ...row, updatedAt: at } });
        // A custom food has at most one serving, whose id the device chose.
        const keep = food.serving?.id;
        await tx
          .delete(foodServings)
          .where(
            keep
              ? and(eq(foodServings.foodId, id), ne(foodServings.id, keep))
              : eq(foodServings.foodId, id),
          );
        if (food.serving) {
          const serving = {
            labelEs: food.serving.label,
            labelEn: food.serving.label,
            grams: food.serving.grams,
            sort: 0,
          };
          await tx
            .insert(foodServings)
            .values({ id: food.serving.id, foodId: id, ...serving })
            .onConflictDoUpdate({
              target: foodServings.id,
              set: serving,
              // An id that is already a serving of another food is left alone.
              setWhere: eq(foodServings.foodId, id),
            });
        }
        return 'saved' as const;
      });
      if (outcome !== 'saved') return outcome;
      const [saved] = await loadFoods(db, eq(foods.id, id));
      return saved!;
    },

    async deleteCustomFood(userId, id) {
      await db.delete(foods).where(and(eq(foods.id, id), eq(foods.ownerId, userId)));
    },

    async getRecipe(userId, id) {
      const [food] = await loadFoods(
        db,
        and(eq(foods.id, id), eq(foods.ownerId, userId), eq(foods.origin, 'recipe')),
      );
      if (!food) return null;
      const [rows, [saved]] = await Promise.all([
        db
          .select()
          .from(recipeIngredients)
          .where(eq(recipeIngredients.recipeId, id))
          .orderBy(asc(recipeIngredients.sort)),
        db.select({ updatedAt: foods.updatedAt }).from(foods).where(eq(foods.id, id)),
      ]);
      return {
        food,
        ingredients: rows.map(toRecipeIngredient),
        updatedAt: saved?.updatedAt ?? new Date(0),
      };
    },

    async upsertRecipe(userId, id, recipe, at) {
      const outcome = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ ownerId: foods.ownerId, origin: foods.origin })
          .from(foods)
          .where(eq(foods.id, id));
        if (existing && (existing.ownerId !== userId || existing.origin !== 'recipe')) {
          return 'not_owner' as const;
        }
        const row = recipeRow(userId, id, recipe);
        await tx
          .insert(foods)
          .values({
            id,
            ...row,
            basedOnRecipeId: recipe.basedOnRecipeId ?? null,
            createdAt: at,
            updatedAt: at,
          })
          .onConflictDoUpdate({ target: foods.id, set: { ...row, updatedAt: at } });

        const servingIds = recipe.servings.map((s) => s.id);
        await tx
          .delete(foodServings)
          .where(and(eq(foodServings.foodId, id), notInArray(foodServings.id, servingIds)));
        for (const [sort, serving] of recipe.servings.entries()) {
          const values = {
            labelEs: serving.labelEs,
            labelEn: serving.labelEn,
            grams: serving.grams,
            sort,
          };
          await tx
            .insert(foodServings)
            .values({ id: serving.id, foodId: id, ...values })
            .onConflictDoUpdate({
              target: foodServings.id,
              set: values,
              // An id that is already a serving of another food is left alone (as for own foods).
              setWhere: eq(foodServings.foodId, id),
            });
        }

        const ingredientIds = recipe.ingredients.map((i) => i.id);
        await tx
          .delete(recipeIngredients)
          .where(
            and(
              eq(recipeIngredients.recipeId, id),
              notInArray(recipeIngredients.id, ingredientIds),
            ),
          );
        for (const [sort, ingredient] of recipe.ingredients.entries()) {
          const values = ingredientRow(ingredient, sort);
          await tx
            .insert(recipeIngredients)
            .values({ id: ingredient.id, recipeId: id, ...values })
            .onConflictDoUpdate({
              target: recipeIngredients.id,
              set: values,
              // An id that is already an ingredient of another recipe is left alone.
              setWhere: eq(recipeIngredients.recipeId, id),
            });
        }
        return 'saved' as const;
      });
      if (outcome !== 'saved') return outcome;
      const [saved] = await loadFoods(db, eq(foods.id, id));
      return saved!;
    },

    async listLoggedProducts(userId, limit) {
      const rows = await db
        .selectDistinct({ id: foods.id })
        .from(mealItems)
        .innerJoin(foods, eq(foods.id, mealItems.foodId))
        .where(and(live(userId), eq(foods.origin, 'off')))
        .limit(limit);
      if (rows.length === 0) return [];
      return loadFoods(
        db,
        inArray(
          foods.id,
          rows.map((r) => r.id),
        ),
      );
    },
  };
}

/**
 * The food log, the favourites, the user's own foods and their recipes' ingredients for "Download my
 * data" (AC23, spec 006 AC22, spec 020 AC19).
 */
export async function exportFoodLog(db: Db, userId: string) {
  const [items, favourites, customFoods, ingredients] = await Promise.all([
    db
      .select()
      .from(mealItems)
      .where(live(userId))
      .orderBy(asc(mealItems.localDate), asc(mealItems.recordedAt)),
    db
      .select({
        foodId: favouriteFoods.foodId,
        key: foods.key,
        createdAt: favouriteFoods.createdAt,
      })
      .from(favouriteFoods)
      .innerJoin(foods, eq(foods.id, favouriteFoods.foodId))
      .where(eq(favouriteFoods.userId, userId))
      .orderBy(desc(favouriteFoods.createdAt)),
    loadFoods(db, eq(foods.ownerId, userId)),
    db
      .select({ ingredient: recipeIngredients })
      .from(recipeIngredients)
      .innerJoin(foods, eq(foods.id, recipeIngredients.recipeId))
      .where(eq(foods.ownerId, userId))
      .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.sort)),
  ]);
  return {
    mealItems: items.map(toMealItem),
    favouriteFoods: favourites.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
    customFoods: customFoods.map((f) => toFood(f, 'es')),
    recipeIngredients: ingredients.map(({ ingredient }) => ({
      recipeId: ingredient.recipeId,
      ...toRecipeIngredient(ingredient),
    })),
  };
}
