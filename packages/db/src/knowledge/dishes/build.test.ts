import { describe, expect, it } from 'vitest';
import type { CatalogEntry } from '../catalog/parse';
import {
  buildDishes,
  dishFoodKey,
  dishVariantName,
  stableUuid,
  toDish,
  type IngredientValues,
} from './build';
import type { DishEntry } from './parse';
import {
  differentValues,
  formatIngredientValues,
  ingredientKeys,
  parseIngredientValues,
} from './values';

const food = (
  key: string,
  nameEs: string,
  nameEn: string,
  over: Partial<CatalogEntry> = {},
): CatalogEntry => ({
  key,
  source: 'ciqual-2025',
  sourceId: key,
  popularity: 5,
  nameEs,
  nameEn,
  synonymsEs: [],
  servings: [],
  unit: 'g',
  density: null,
  dietOrigin: 'plant',
  allergens: [],
  containsAlcohol: false,
  ...over,
});

const per100 = (
  kcal: number,
  proteinG: number,
  carbsG: number,
  fatG: number,
): IngredientValues => ({
  kcal,
  proteinG,
  carbsG,
  fatG,
  fiberG: null,
});

const FOODS = new Map(
  [
    food('c-pan', 'Pan integral', 'Wholemeal bread', { allergens: ['en:gluten'] }),
    food('b-tomate', 'Tomate', 'Tomato'),
    food('d-pollo', 'Pechuga de pollo', 'Chicken breast', { dietOrigin: 'meat' }),
    food('c-leche', 'Leche', 'Milk', {
      unit: 'ml',
      density: 1.03,
      dietOrigin: 'dairy_egg',
      allergens: ['en:milk'],
    }),
    food('x-raw', 'Sin curar', 'Uncurated', { dietOrigin: null }),
  ].map((f) => [f.key, f]),
);
const VALUES = new Map([
  ['c-pan', per100(234, 8.7, 41.2, 1.7)],
  ['b-tomate', per100(19, 0.6, 3.7, 0)],
  ['d-pollo', per100(110, 23.4, 0, 1.5)],
  ['c-leche', per100(49, 3.6, 5.2, 1.6)],
  ['x-raw', per100(100, 1, 1, 1)],
]);

const dish = (over: Partial<DishEntry> = {}): DishEntry => ({
  key: 'tostadas',
  nameEs: 'Tostadas con tomate',
  nameEn: 'Toast with tomato',
  mealTypes: ['breakfast'],
  diets: ['omnivore', 'pescatarian', 'vegetarian', 'vegan'],
  allergens: ['en:gluten'],
  prepMinutes: 5,
  pregnancyAvoid: false,
  stepsEs: ['Tuesta el pan.'],
  stepsEn: ['Toast the bread.'],
  variants: [
    {
      variant: 'balanced',
      ingredients: [
        { foodKey: 'c-pan', quantity: 80 },
        { foodKey: 'b-tomate', quantity: 100 },
      ],
    },
  ],
  ...over,
});

describe('buildDishes (spec 025 AC1)', () => {
  it('computes each variant as a recipe of one serving from its ingredients', () => {
    const [built] = buildDishes([dish()], FOODS, VALUES);
    expect(built!.issues).toEqual([]);
    const variant = built!.variants[0]!;
    expect(variant.computation.servingQuantity).toBe(180);
    expect(variant.computation.perServing.kcal).toBeCloseTo(187.2 + 19, 0);
    expect(variant.ingredients.map((i) => [i.ingredient.label, i.ingredient.quantity])).toEqual([
      ['Pan integral', 80],
      ['Tomate', 100],
    ]);
  });

  it('weighs a drink in ml with its density', () => {
    const [built] = buildDishes(
      [
        dish({
          key: 'leche',
          nameEs: 'Vaso de leche',
          nameEn: 'Glass of milk',
          diets: ['omnivore', 'pescatarian', 'vegetarian'],
          allergens: ['en:milk'],
          stepsEs: ['Sirve.'],
          stepsEn: ['Serve.'],
          variants: [{ variant: 'balanced', ingredients: [{ foodKey: 'c-leche', quantity: 200 }] }],
        }),
      ],
      FOODS,
      VALUES,
    );
    expect(built!.issues).toEqual([]);
    expect(built!.variants[0]!.computation.servingQuantity).toBe(206);
    expect(built!.variants[0]!.computation.perServing.kcal).toBeCloseTo(98, 0);
  });

  it('reports unknown foods and foods without values', () => {
    const [built] = buildDishes(
      [
        dish({
          variants: [
            {
              variant: 'balanced',
              ingredients: [
                { foodKey: 'c-pan', quantity: 80 },
                { foodKey: 'b-nada', quantity: 10 },
                { foodKey: 'd-pollo', quantity: 10 },
              ],
            },
          ],
        }),
      ],
      FOODS,
      new Map([...VALUES].filter(([key]) => key !== 'd-pollo')),
    );
    expect(built!.issues).toEqual([
      { kind: 'unknown_food', food: 'b-nada' },
      { kind: 'no_values', food: 'd-pollo' },
    ]);
  });

  it('runs checkDish: uncurated foods, allergens said by a name, diets, intents', () => {
    const [built] = buildDishes(
      [
        dish({
          allergens: [],
          stepsEs: ['Sirve con queso.'],
          variants: [
            {
              variant: 'balanced',
              ingredients: [
                { foodKey: 'c-pan', quantity: 80 },
                { foodKey: 'd-pollo', quantity: 100 },
                { foodKey: 'x-raw', quantity: 10 },
              ],
            },
            {
              variant: 'high_protein',
              ingredients: [{ foodKey: 'c-pan', quantity: 100 }],
            },
          ],
        }),
      ],
      FOODS,
      VALUES,
    );
    expect(built!.issues).toEqual(
      expect.arrayContaining([
        { kind: 'uncurated_ingredient', food: 'x-raw' },
        { kind: 'missing_allergen', allergen: 'en:gluten', food: 'c-pan' },
        { kind: 'missing_allergen', allergen: 'en:milk', food: 'dish' },
        { kind: 'diet_mismatch', expected: ['omnivore'] },
        { kind: 'variant_intent', variant: 'high_protein' },
      ]),
    );
  });

  it('names a variant after its dish, and gives the same ids every time', () => {
    expect(dishVariantName(dish(), 'balanced', 'es')).toBe('Tostadas con tomate');
    expect(dishVariantName(dish(), 'light', 'es')).toBe('Tostadas con tomate · ligero');
    expect(dishVariantName(dish(), 'high_protein', 'en')).toBe('Toast with tomato · high protein');
    expect(dishFoodKey('tostadas', 'energy')).toBe('dish-tostadas-energy');
    expect(stableUuid('a')).toBe(stableUuid('a'));
    expect(stableUuid('a')).not.toBe(stableUuid('b'));
    expect(stableUuid('a')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('gives the dish as the API returns it, with every name for the checks', () => {
    const [built] = buildDishes([dish()], FOODS, VALUES);
    const result = toDish(built!, 'en');
    expect(result).toMatchObject({
      key: 'tostadas',
      name: 'Toast with tomato',
      steps: ['Toast the bread.'],
      names: [
        'Tostadas con tomate',
        'Toast with tomato',
        'Pan integral',
        'Wholemeal bread',
        'Tomate',
        'Tomato',
      ],
    });
    const food = result.variants[0]!.food;
    expect(food).toMatchObject({ origin: 'dish', name: 'Toast with tomato', unit: 'g' });
    expect(food.servings).toEqual([{ id: expect.any(String), label: '1 serving', grams: 180 }]);
    expect(result.variants[0]!.ingredients.map((i) => i.label)).toEqual([
      'Wholemeal bread',
      'Tomato',
    ]);
  });
});

describe('the ingredient values snapshot', () => {
  it('lists every food the dishes use, writes and reads back the same values', () => {
    expect(ingredientKeys([dish()])).toEqual(['b-tomate', 'c-pan']);
    const values = new Map([
      ['c-pan', per100(234, 8.7, 41.2, 1.7)],
      ['b-tomate', { ...per100(19, 0.6, 3.7, 0), fiberG: 1.2 }],
    ]);
    const text = formatIngredientValues(values);
    expect(text.split('\n')[1]).toBe('b-tomate,19,0.6,3.7,0,1.2');
    expect(differentValues(parseIngredientValues(text), values)).toEqual([]);
  });

  it('lists the foods whose values changed or are only on one side', () => {
    const a = new Map([
      ['c-pan', per100(234, 8.7, 41.2, 1.7)],
      ['b-tomate', per100(19, 0.6, 3.7, 0)],
    ]);
    const b = new Map([
      ['c-pan', per100(235, 8.7, 41.2, 1.7)],
      ['d-pollo', per100(110, 23.4, 0, 1.5)],
    ]);
    expect(differentValues(a, b)).toEqual(['b-tomate', 'c-pan', 'd-pollo']);
  });
});
