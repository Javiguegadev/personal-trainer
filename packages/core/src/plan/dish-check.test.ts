import { describe, expect, it } from 'vitest';
import {
  checkDish,
  dietsFor,
  meetsIntent,
  type DishCheckIngredient,
  type DishCheckInput,
} from './dish-check';

const food = (
  key: string,
  dietOrigin: DishCheckIngredient['dietOrigin'],
  tags: string[] = [],
  names: string[] = [key],
): DishCheckIngredient => ({ key, names, allergensCurated: true, tags, dietOrigin });

const CHICKEN = food('pechuga-pollo', 'meat', [], ['Pechuga de pollo', 'Chicken breast']);
const RICE = food('arroz-blanco', 'plant', [], ['Arroz blanco', 'White rice']);
const YOGURT = food('yogur-natural', 'dairy_egg', ['en:milk'], ['Yogur natural', 'Plain yogurt']);

const curry = (overrides: Partial<DishCheckInput> = {}): DishCheckInput => ({
  names: [
    'Pollo al curry con arroz',
    'Chicken curry with rice',
    'Dora el pollo.',
    'Brown the chicken.',
  ],
  diets: ['omnivore'],
  allergens: ['en:milk'],
  variants: [
    {
      variant: 'balanced',
      perServing: { kcal: 600, proteinG: 35, carbsG: 70, grams: 300 },
      ingredients: [CHICKEN, RICE, YOGURT],
    },
    {
      variant: 'high_protein',
      perServing: { kcal: 600, proteinG: 50, carbsG: 50, grams: 300 },
      ingredients: [CHICKEN, RICE, YOGURT],
    },
    {
      variant: 'light',
      perServing: { kcal: 450, proteinG: 35, carbsG: 40, grams: 300 },
      ingredients: [CHICKEN, RICE, YOGURT],
    },
    {
      variant: 'energy',
      perServing: { kcal: 750, proteinG: 35, carbsG: 100, grams: 300 },
      ingredients: [CHICKEN, RICE, YOGURT],
    },
  ],
  ...overrides,
});

describe('dietsFor (AC1)', () => {
  it('derives the diets from the ingredients’ origins', () => {
    expect(dietsFor(['plant'])).toEqual(['omnivore', 'pescatarian', 'vegetarian', 'vegan']);
    expect(dietsFor(['plant', 'dairy_egg'])).toEqual(['omnivore', 'pescatarian', 'vegetarian']);
    expect(dietsFor(['plant', 'fish'])).toEqual(['omnivore', 'pescatarian']);
    expect(dietsFor(['fish', 'meat'])).toEqual(['omnivore']);
  });
});

describe('meetsIntent (AC1)', () => {
  const balanced = { kcal: 600, proteinG: 30, carbsG: 70, grams: 300 };

  it('asks 25 % of the kcal from protein, 20 % fewer kcal, or 50 % from carbohydrate', () => {
    expect(
      meetsIntent('high_protein', { kcal: 600, proteinG: 37.5, carbsG: 50, grams: 300 }, balanced),
    ).toBe(true);
    expect(
      meetsIntent('high_protein', { kcal: 600, proteinG: 37, carbsG: 50, grams: 300 }, balanced),
    ).toBe(false);
    expect(
      meetsIntent('light', { kcal: 480, proteinG: 30, carbsG: 50, grams: 300 }, balanced),
    ).toBe(true);
    expect(
      meetsIntent('light', { kcal: 481, proteinG: 30, carbsG: 50, grams: 300 }, balanced),
    ).toBe(false);
    expect(meetsIntent('light', { kcal: 300, proteinG: 30, carbsG: 50, grams: 300 }, null)).toBe(
      false,
    );
    expect(
      meetsIntent('energy', { kcal: 800, proteinG: 30, carbsG: 100, grams: 300 }, balanced),
    ).toBe(true);
    expect(
      meetsIntent('energy', { kcal: 800, proteinG: 30, carbsG: 99, grams: 300 }, balanced),
    ).toBe(false);
  });
});

describe('checkDish (AC1)', () => {
  it('passes a dish true to its ingredients', () => {
    expect(checkDish(curry())).toEqual([]);
  });

  it('fails an ingredient without curated tags or origin', () => {
    const raw = { ...RICE, key: 'arroz-crudo', allergensCurated: false };
    const dish = curry({
      variants: [
        {
          variant: 'balanced',
          perServing: { kcal: 600, proteinG: 35, carbsG: 70, grams: 300 },
          ingredients: [CHICKEN, raw, YOGURT],
        },
      ],
    });
    expect(checkDish(dish)).toContainEqual({ kind: 'uncurated_ingredient', food: 'arroz-crudo' });
  });

  it('fails a dish that misses an ingredient’s tag or one its name says', () => {
    expect(checkDish(curry({ allergens: [] }))).toContainEqual({
      kind: 'missing_allergen',
      allergen: 'en:milk',
      food: 'yogur-natural',
    });
    const bread = food('pan-blanco', 'plant', [], ['Pan blanco', 'White bread']);
    const dish = curry({
      variants: [
        {
          variant: 'balanced',
          perServing: { kcal: 600, proteinG: 35, carbsG: 70, grams: 300 },
          ingredients: [CHICKEN, bread, YOGURT],
        },
      ],
    });
    expect(checkDish(dish)).toContainEqual({
      kind: 'missing_allergen',
      allergen: 'en:gluten',
      food: 'pan-blanco',
    });
  });

  it('fails diets that do not match the origins', () => {
    expect(checkDish(curry({ diets: ['omnivore', 'pescatarian'] }))).toContainEqual({
      kind: 'diet_mismatch',
      expected: ['omnivore'],
    });
  });

  it('fails a variant outside its intent, a missing base and a long recipe', () => {
    const base = curry();
    const [balanced, highProtein] = base.variants;
    expect(
      checkDish({
        ...base,
        variants: [
          balanced!,
          { ...highProtein!, perServing: { kcal: 600, proteinG: 30, carbsG: 70, grams: 300 } },
        ],
      }),
    ).toEqual([{ kind: 'variant_intent', variant: 'high_protein' }]);
    expect(checkDish({ ...base, variants: [highProtein!] })).toContainEqual({
      kind: 'no_balanced',
    });
    const many = Array.from({ length: 9 }, (_, i) => food(`f${i}`, 'meat'));
    expect(checkDish({ ...base, variants: [{ ...balanced!, ingredients: many }] })).toContainEqual({
      kind: 'too_many_ingredients',
      variant: 'balanced',
    });
  });
});

describe('checkDish after the domain review', () => {
  it('fails an allergen said by the dish name or steps', () => {
    const dish = curry({ names: ['Pollo empanado', 'Rebozar en pan rallado.'] });
    expect(checkDish(dish)).toContainEqual({
      kind: 'missing_allergen',
      allergen: 'en:gluten',
      food: 'dish',
    });
  });

  it('asks a light serving of the same volume', () => {
    const balanced = { kcal: 600, proteinG: 30, carbsG: 70, grams: 300 };
    expect(
      meetsIntent('light', { kcal: 450, proteinG: 30, carbsG: 50, grams: 280 }, balanced),
    ).toBe(true);
    expect(
      meetsIntent('light', { kcal: 450, proteinG: 30, carbsG: 50, grams: 220 }, balanced),
    ).toBe(false);
  });
});
