/**
 * The dish catalog (spec 025) read from the real dev database, after `import:foods` and
 * `import:dishes`. Read-only. Opt-in:
 *
 *   pnpm --filter @pt/api test:integration
 *
 * Skipped unless DATABASE_URL is set. Never point it at production.
 */
import { DISH_VARIANTS, DishListResponseSchema } from '@pt/contracts';
import { createDb } from '@pt/db';
import { afterAll, describe, expect, it } from 'vitest';
import { listDishes } from '../services/dishes';
import { createDishStore } from './dish-store';
import { createFoodStore } from './food-store';

const { DATABASE_URL } = process.env;
const db = DATABASE_URL ? createDb(DATABASE_URL) : null;

afterAll(async () => {
  await db?.$client.end();
});

describe.skipIf(!db)('dish store on the dev database', () => {
  it('reads every dish with its variants, their foods and ingredients', async () => {
    const [{ dishes, version }, foods] = await Promise.all([
      createDishStore(db!).listDishes(),
      createFoodStore(db!).listCatalog(),
    ]);
    expect(dishes.length).toBeGreaterThanOrEqual(60);
    expect(version).toMatch(/^\d+-\d+-\d+$/);
    const byId = new Map(foods.map((f) => [f.id, f]));
    for (const dish of dishes) {
      expect(dish.variants.length, dish.key).toBeGreaterThan(0);
      expect(dish.variants.map((v) => v.variant)).toContain('balanced');
      for (const variant of dish.variants) {
        const food = byId.get(variant.foodId);
        expect(food?.origin, dish.key).toBe('dish');
        expect(food?.servings, dish.key).toHaveLength(1);
        expect(food?.recipe?.ingredients, dish.key).toBe(variant.ingredients.length);
        expect(variant.ingredients.length, dish.key).toBeGreaterThan(0);
        for (const ingredient of variant.ingredients) {
          expect(byId.get(ingredient.foodId ?? '')?.origin, dish.key).toBe('catalog');
        }
      }
    }

    const list = DishListResponseSchema.parse(
      listDishes(
        { dishes, byId: new Map(dishes.map((d) => [d.id, d])), version },
        { foods, byId, index: { foods: [] }, draftIndex: { foods: [] } },
        'en',
      ),
    );
    expect(list.dishes).toHaveLength(dishes.length);
    for (const dish of list.dishes) {
      const order = dish.variants.map((v) => DISH_VARIANTS.indexOf(v.variant));
      expect(order, dish.key).toEqual([...order].sort((a, b) => a - b));
    }
  });
});
