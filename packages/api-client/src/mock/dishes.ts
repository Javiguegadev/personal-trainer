/**
 * The dish catalog of the mock backend (spec 025): the 60 dishes of the real CSVs, written by
 * `pnpm --filter @pt/db dishes:snapshot` into `dishes.json` with the per-100 values of their
 * ingredients. Each variant is computed here with the same `@pt/core` functions as `import:dishes`
 * (`ingredientFromFood`, `recipeNutrition`), as a catalog food of origin `dish` with one serving. The
 * ids are fixed by the order of the file, so a reload keeps the mock plan and log valid.
 */
import {
  CATALOG_FOOD_FIELDS,
  DISH_VARIANTS,
  DishDietSchema,
  DishVariantSchema,
  EuAllergenSchema,
  MealTypeSchema,
  RECIPE_SERVING_LABELS,
  type Dish,
  type DishListResponse,
  type Food,
  type Locale,
  type RecipeIngredient,
} from '@pt/contracts';
import { ingredientFromFood, recipeNutrition, type SearchableFood } from '@pt/core';
import { z } from 'zod';
import data from './dishes.json';
import { MOCK_CATALOG } from './foods';

const Per100Schema = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
  z.number().nullable(),
]);

const DataSchema = z.object({
  foods: z.array(
    z.object({
      key: z.string(),
      nameEs: z.string(),
      nameEn: z.string(),
      unit: z.enum(['g', 'ml']),
      density: z.number().nullable(),
      per100: Per100Schema,
    }),
  ),
  dishes: z.array(
    z.object({
      key: z.string(),
      nameEs: z.string(),
      nameEn: z.string(),
      stepsEs: z.array(z.string()),
      stepsEn: z.array(z.string()),
      mealTypes: z.array(MealTypeSchema),
      diets: z.array(DishDietSchema),
      allergens: z.array(EuAllergenSchema),
      prepMinutes: z.number().int(),
      pregnancyAvoid: z.boolean(),
      variants: z.array(
        z.object({
          variant: DishVariantSchema,
          nameEs: z.string(),
          nameEn: z.string(),
          ingredients: z.array(z.tuple([z.string(), z.number()])),
        }),
      ),
    }),
  ),
});

const DATA = DataSchema.parse(data);

/** Changes when the file changes, as the API's version. */
export const MOCK_DISHES_VERSION = `mock:${DATA.dishes.length}-${DATA.dishes.reduce(
  (n, d) => n + d.variants.length,
  0,
)}`;

const id = (prefix: string, n: number) =>
  `00000000-0000-4000-${prefix}-${n.toString(16).padStart(12, '0')}`;

const catalogByKey = new Map(MOCK_CATALOG.map((f) => [f.key, f]));

/** An ingredient as a food: the mock catalog's when it has it (same id), else one of its own. */
const ingredientFoods = new Map(
  DATA.foods.map((f, i) => {
    const [kcal, proteinG, carbsG, fatG, fiberG] = f.per100;
    const known = catalogByKey.get(f.key);
    const food = (locale: Locale): Food => ({
      ...CATALOG_FOOD_FIELDS,
      id: known?.id ?? id('b400', i + 1),
      key: f.key,
      name: locale === 'en' ? f.nameEn : f.nameEs,
      per100g: { kcal, proteinG, carbsG, fatG, fiberG },
      servings: [],
      source: 'ciqual-2025',
      unit: f.unit,
      density: f.density,
    });
    return [f.key, { es: food('es'), en: food('en') }] as const;
  }),
);

interface MockVariant {
  variant: (typeof DISH_VARIANTS)[number];
  food: Record<Locale, Food>;
  ingredients: Record<Locale, RecipeIngredient[]>;
}

interface MockDish {
  id: string;
  entry: (typeof DATA.dishes)[number];
  /** Every name of the dish and its ingredients, es and en (D15). */
  names: string[];
  variants: MockVariant[];
}

let ingredientCounter = 0;

const DISHES: MockDish[] = DATA.dishes.map((entry, d) => {
  const names = new Set([entry.nameEs, entry.nameEn]);
  const variants = [...entry.variants]
    .sort((a, b) => DISH_VARIANTS.indexOf(a.variant) - DISH_VARIANTS.indexOf(b.variant))
    .map((v): MockVariant => {
      const n = d * DISH_VARIANTS.length + DISH_VARIANTS.indexOf(v.variant) + 1;
      const rows = v.ingredients.map(([key, quantity]) => {
        const foods = ingredientFoods.get(key);
        if (!foods) throw new Error(`mock dishes: unknown ingredient ${key}`);
        names.add(foods.es.name);
        names.add(foods.en.name);
        const rowId = id('b300', ++ingredientCounter);
        const portion = { kind: 'grams', grams: quantity } as const;
        const es = ingredientFromFood(rowId, foods.es, portion);
        const en = ingredientFromFood(rowId, foods.en, portion);
        if (!es || !en) throw new Error(`mock dishes: no portion of ${key}`);
        return { es, en, density: foods.es.density };
      });
      const computation = recipeNutrition({
        unit: 'g',
        servings: 1,
        totalQuantity: null,
        parts: rows.map(({ es, density }) => ({
          quantity: es.quantity,
          unit: es.unit,
          density,
          nutrients: es.nutrients,
        })),
      });
      const food = (locale: Locale): Food => ({
        ...CATALOG_FOOD_FIELDS,
        id: id('b100', n),
        key: `dish-${entry.key}-${v.variant}`,
        name: locale === 'en' ? v.nameEn : v.nameEs,
        per100g: computation.per100,
        servings: [
          {
            id: id('b200', n),
            label: RECIPE_SERVING_LABELS.one[locale],
            grams: computation.servingQuantity,
          },
        ],
        source: 'pt-dishes',
        origin: 'dish',
        allergens: entry.allergens,
        recipe: { servings: 1, totalQuantity: null, ingredients: rows.length },
      });
      return {
        variant: v.variant,
        food: { es: food('es'), en: food('en') },
        ingredients: { es: rows.map((r) => r.es), en: rows.map((r) => r.en) },
      };
    });
  return { id: id('b000', d + 1), entry, names: [...names], variants };
});

const dishById = new Map(DISHES.map((dish) => [dish.id, dish]));

/** The dish variants' foods by id, in both locales (AC2: found, logged and planned as any food). */
export const MOCK_DISH_FOODS = new Map(
  DISHES.flatMap((dish) => dish.variants.map((v) => [v.food.es.id, v.food] as const)),
);

/** The variants' foods for the user's food search; never for the AI drafts (D20). */
export const MOCK_DISH_SEARCHABLE: SearchableFood[] = DISHES.flatMap((dish) =>
  dish.variants.map((v) => ({
    id: v.food.es.id,
    nameEs: v.food.es.name,
    nameEn: v.food.en.name,
    synonymsEs: [],
    // After a plain food of the same match, as the importer stores them.
    popularity: 5,
  })),
);

function toDish(dish: MockDish, locale: Locale): Dish {
  const { entry } = dish;
  return {
    id: dish.id,
    key: entry.key,
    name: locale === 'en' ? entry.nameEn : entry.nameEs,
    names: dish.names,
    steps: locale === 'en' ? entry.stepsEn : entry.stepsEs,
    mealTypes: entry.mealTypes,
    diets: entry.diets,
    allergens: entry.allergens,
    prepMinutes: entry.prepMinutes,
    pregnancyAvoid: entry.pregnancyAvoid,
    variants: dish.variants.map((v) => ({
      variant: v.variant,
      food: v.food[locale],
      ingredients: v.ingredients[locale],
    })),
  };
}

/** `GET /dishes` of the mock. */
export function mockDishList(locale: Locale): DishListResponse {
  return { version: MOCK_DISHES_VERSION, dishes: DISHES.map((dish) => toDish(dish, locale)) };
}

/** `GET /dishes/{id}` of the mock; null for an unknown id. */
export function mockDishById(dishId: string, locale: Locale): Dish | null {
  const dish = dishById.get(dishId);
  return dish ? toDish(dish, locale) : null;
}
