/**
 * Imports the dish catalog (spec 025 AC1):
 *
 *   pnpm --filter @pt/db import:dishes
 *
 * Run `import:foods` first: the dish ingredients are catalog foods, curated with their origin and
 * allergens. Reads the dish CSVs, computes every variant with `@pt/core` from the CIQUAL values (and
 * refuses to run when they differ from the committed snapshot, or when a dish fails its checks), then
 * upserts `dishes`, each variant as a `dish` food with its serving and `recipe_ingredients`, and
 * `dish_variants`. Idempotent: rows are matched by key and keep their ids, so logged and planned items
 * keep pointing to them; dishes and variants no longer in the CSVs are deleted (their log items keep
 * their snapshot).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, gt, inArray, notInArray, sql } from 'drizzle-orm';
import { RECIPE_SERVING_LABELS } from '@pt/contracts';
import { createDb } from '../client';
import {
  dishVariants,
  dishes,
  foodServings,
  foods,
  knowledgeSources,
  recipeIngredients,
} from '../schema';
import { ciqualCatalogRows } from './ciqual/cache';
import { buildDishes, dishFoodKey, dishVariantName } from './dishes/build';
import { loadDishFiles } from './dishes/load';
import { differentValues, ingredientKeys, valuesFromRows } from './dishes/values';
import { PT_DISHES } from './sources';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');

  const files = loadDishFiles();
  if (files.catalog.errors.length || files.parsed.errors.length) {
    fail('The CSVs have errors: run the db tests or `dishes:snapshot` to list them.');
  }
  const keys = ingredientKeys(files.parsed.dishes);
  const report = await ciqualCatalogRows(
    keys.flatMap((key) => (files.foods.has(key) ? [files.foods.get(key)!] : [])),
  );
  const values = valuesFromRows(report.rows, keys);
  const changed = differentValues(values, files.values);
  if (changed.length) {
    fail(
      `The snapshot differs from CIQUAL for ${changed.join(', ')}: run \`dishes:snapshot\`, review, commit.`,
    );
  }
  const built = buildDishes(files.parsed.dishes, files.foods, values);
  const withIssues = built.filter((d) => d.issues.length);
  if (withIssues.length) {
    fail(
      withIssues
        .map((d) => `${d.entry.key}: ${d.issues.map((i) => JSON.stringify(i)).join('; ')}`)
        .join('\n'),
    );
  }

  const db = createDb(databaseUrl);
  try {
    await db.transaction(async (tx) => {
      const source = { ...PT_DISHES, importedAt: new Date() };
      await tx
        .insert(knowledgeSources)
        .values(source)
        .onConflictDoUpdate({ target: knowledgeSources.id, set: source });

      const stored = await tx
        .select({ id: foods.id, key: foods.key, curated: foods.allergensCurated })
        .from(foods)
        .where(inArray(foods.key, keys));
      const ingredientIds = new Map(stored.map((f) => [f.key, f.id]));
      const missing = keys.filter((key) => !stored.find((f) => f.key === key && f.curated));
      if (missing.length) {
        throw new Error(
          `Not imported or not curated (run import:foods first): ${missing.join(', ')}`,
        );
      }

      const foodKeys: string[] = [];
      for (const { entry, variants } of built) {
        const dishRow = {
          key: entry.key,
          nameEs: entry.nameEs,
          nameEn: entry.nameEn,
          stepsEs: entry.stepsEs,
          stepsEn: entry.stepsEn,
          mealTypes: entry.mealTypes,
          diets: entry.diets,
          allergens: entry.allergens,
          prepMinutes: entry.prepMinutes,
          pregnancyAvoid: entry.pregnancyAvoid,
          source: PT_DISHES.id,
          version: PT_DISHES.version,
        };
        const [dish] = await tx
          .insert(dishes)
          .values(dishRow)
          .onConflictDoUpdate({ target: dishes.key, set: { ...dishRow, updatedAt: sql`now()` } })
          .returning({ id: dishes.id });
        const dishId = dish!.id;

        for (const variant of variants) {
          const key = dishFoodKey(entry.key, variant.variant);
          foodKeys.push(key);
          const per100 = variant.computation.per100;
          const foodRow = {
            key,
            source: PT_DISHES.id,
            sourceId: `${entry.key}:${variant.variant}`,
            nameEs: dishVariantName(entry, variant.variant, 'es'),
            nameEn: dishVariantName(entry, variant.variant, 'en'),
            popularity: 5,
            kcal100g: per100.kcal,
            proteinG100g: per100.proteinG,
            carbsG100g: per100.carbsG,
            fatG100g: per100.fatG,
            fiberG100g: per100.fiberG,
            origin: 'dish' as const,
            quantityUnit: 'g' as const,
            recipeServings: 1,
            recipeTotal: null,
            allergens: entry.allergens,
            allergensCurated: true,
          };
          const [food] = await tx
            .insert(foods)
            .values(foodRow)
            .onConflictDoUpdate({ target: foods.key, set: { ...foodRow, updatedAt: sql`now()` } })
            .returning({ id: foods.id });
          const foodId = food!.id;

          // One serving, "1 ración": its id is kept, planned and logged items point to it.
          const serving = {
            labelEs: RECIPE_SERVING_LABELS.one.es,
            labelEn: RECIPE_SERVING_LABELS.one.en,
            grams: variant.computation.servingQuantity,
          };
          const [current] = await tx
            .select({ id: foodServings.id })
            .from(foodServings)
            .where(and(eq(foodServings.foodId, foodId), eq(foodServings.sort, 0)));
          if (current) {
            await tx.update(foodServings).set(serving).where(eq(foodServings.id, current.id));
          } else {
            await tx.insert(foodServings).values({ ...serving, foodId, sort: 0 });
          }
          await tx
            .delete(foodServings)
            .where(and(eq(foodServings.foodId, foodId), gt(foodServings.sort, 0)));

          const existing = await tx
            .select({ id: recipeIngredients.id, sort: recipeIngredients.sort })
            .from(recipeIngredients)
            .where(eq(recipeIngredients.recipeId, foodId));
          for (const [
            sort,
            { entry: ingredientFood, ingredient },
          ] of variant.ingredients.entries()) {
            const row = {
              foodId: ingredientIds.get(ingredientFood.key)!,
              servingId: null,
              servings: null,
              servingLabel: null,
              quantity: ingredient.quantity,
              quantityUnit: ingredient.unit,
              label: ingredientFood.nameEs,
              kcal: ingredient.nutrients.kcal,
              proteinG: ingredient.nutrients.proteinG,
              carbsG: ingredient.nutrients.carbsG,
              fatG: ingredient.nutrients.fatG,
              fiberG: ingredient.nutrients.fiberG,
            };
            const same = existing.find((e) => e.sort === sort);
            if (same) {
              await tx.update(recipeIngredients).set(row).where(eq(recipeIngredients.id, same.id));
            } else {
              await tx
                .insert(recipeIngredients)
                .values({ ...row, id: randomUUID(), recipeId: foodId, sort });
            }
          }
          await tx
            .delete(recipeIngredients)
            .where(
              and(
                eq(recipeIngredients.recipeId, foodId),
                gt(recipeIngredients.sort, variant.ingredients.length - 1),
              ),
            );

          await tx
            .insert(dishVariants)
            .values({ dishId, variant: variant.variant, foodId })
            .onConflictDoUpdate({
              target: [dishVariants.dishId, dishVariants.variant],
              set: { foodId },
            });
        }
        await tx.delete(dishVariants).where(
          and(
            eq(dishVariants.dishId, dishId),
            notInArray(
              dishVariants.variant,
              variants.map((v) => v.variant),
            ),
          ),
        );
      }

      // Variants and dishes no longer in the CSVs.
      const gone = await tx
        .delete(foods)
        .where(and(eq(foods.source, PT_DISHES.id), notInArray(foods.key, foodKeys)))
        .returning({ key: foods.key });
      const goneDishes = await tx
        .delete(dishes)
        .where(
          notInArray(
            dishes.key,
            built.map((d) => d.entry.key),
          ),
        )
        .returning({ key: dishes.key });
      if (gone.length || goneDishes.length) {
        console.log(
          `Deleted ${goneDishes.length} dishes and ${gone.length} variant foods: ${[...goneDishes, ...gone].map((r) => r.key).join(', ')}`,
        );
      }
    });
  } finally {
    await db.$client.end();
  }
  console.log(
    `Imported ${built.length} dishes and ${built.reduce((n, d) => n + d.variants.length, 0)} variants.`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
