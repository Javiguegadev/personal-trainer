import {
  DishDietSchema,
  EuAllergenSchema,
  type DishDiet,
  type EuAllergen,
  type RecipeIngredient,
} from '@pt/contracts';
import { asc, inArray, schema, type Db } from '@pt/db';
import type { Store, StoredDish } from '../deps';
import { toRecipeIngredient } from './food-store';

const { dishes, dishVariants, recipeIngredients } = schema;

const isDiet = (value: string): value is DishDiet => DishDietSchema.safeParse(value).success;
const isAllergen = (value: string): value is EuAllergen =>
  EuAllergenSchema.safeParse(value).success;

/** The dish catalog (spec 025), on Drizzle. Only the importer writes it. */
export function createDishStore(db: Db): Pick<Store, 'listDishes'> {
  return {
    async listDishes() {
      const [dishRows, variantRows] = await Promise.all([
        db.select().from(dishes).orderBy(asc(dishes.key)),
        db.select().from(dishVariants),
      ]);
      const foodIds = variantRows.map((v) => v.foodId);
      const ingredientRows =
        foodIds.length > 0
          ? await db
              .select()
              .from(recipeIngredients)
              .where(inArray(recipeIngredients.recipeId, foodIds))
              .orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.sort))
          : [];
      const ingredients = new Map<string, RecipeIngredient[]>();
      for (const row of ingredientRows) {
        const list = ingredients.get(row.recipeId) ?? [];
        list.push(toRecipeIngredient(row));
        ingredients.set(row.recipeId, list);
      }
      const variants = new Map<string, StoredDish['variants']>();
      for (const row of variantRows) {
        const list = variants.get(row.dishId) ?? [];
        list.push({
          variant: row.variant,
          foodId: row.foodId,
          ingredients: ingredients.get(row.foodId) ?? [],
        });
        variants.set(row.dishId, list);
      }
      // Every import touches `updated_at`, so the latest one and the counts tell the device it changed.
      const latest = dishRows.reduce((max, r) => Math.max(max, r.updatedAt.getTime()), 0);
      return {
        version: `${dishRows.length}-${variantRows.length}-${latest}`,
        dishes: dishRows.map((row) => ({
          id: row.id,
          key: row.key,
          nameEs: row.nameEs,
          nameEn: row.nameEn,
          stepsEs: row.stepsEs,
          stepsEn: row.stepsEn,
          mealTypes: row.mealTypes,
          // The table's checks hold these lists to the contract's values.
          diets: row.diets.filter(isDiet),
          allergens: row.allergens.filter(isAllergen),
          prepMinutes: row.prepMinutes,
          pregnancyAvoid: row.pregnancyAvoid,
          variants: variants.get(row.id) ?? [],
        })),
      };
    },
  };
}
