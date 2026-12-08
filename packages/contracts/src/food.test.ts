import { describe, expect, it } from 'vitest';
import { PortionSchema, RECIPE_LIMITS, RecipeUpsertRequestSchema } from './food';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const recipe = (overrides: Record<string, unknown> = {}) => ({
  name: 'Batido de proteínas',
  unit: 'ml',
  servings: 1,
  totalQuantity: null,
  ingredients: [
    { kind: 'food', id: id(1), foodId: id(10), portion: { kind: 'grams', grams: 300 } },
    { kind: 'kept', id: id(2) },
  ],
  servingIds: { one: id(20), whole: id(21) },
  ...overrides,
});

describe('PortionSchema (spec 020 AC5)', () => {
  it('takes grams with or without the unit they were written in', () => {
    expect(PortionSchema.parse({ kind: 'grams', grams: 250 })).toEqual({
      kind: 'grams',
      grams: 250,
    });
    expect(PortionSchema.parse({ kind: 'grams', grams: 250, unit: 'g' }).kind).toBe('grams');
    expect(PortionSchema.safeParse({ kind: 'grams', grams: 250, unit: 'l' }).success).toBe(false);
  });
});

describe('RecipeUpsertRequestSchema (spec 020 AC8–AC13)', () => {
  it('accepts a recipe of food and kept ingredients, defaulting the locale', () => {
    const parsed = RecipeUpsertRequestSchema.parse(recipe());
    expect(parsed.locale).toBe('es');
    expect(parsed.ingredients).toHaveLength(2);
  });

  it('needs 1 to 40 ingredients with distinct ids', () => {
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ ingredients: [] })).success).toBe(false);
    const many = Array.from({ length: RECIPE_LIMITS.ingredientsMax + 1 }, (_, i) => ({
      kind: 'kept',
      id: id(100 + i),
    }));
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ ingredients: many })).success).toBe(false);
    const twice = [
      { kind: 'kept', id: id(1) },
      { kind: 'kept', id: id(1) },
    ];
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ ingredients: twice })).success).toBe(false);
  });

  it('keeps servings, the final quantity and the name within their limits', () => {
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ servings: 0 })).success).toBe(false);
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ servings: 21 })).success).toBe(false);
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ servings: 1.5 })).success).toBe(false);
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ totalQuantity: 20001 })).success).toBe(
      false,
    );
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ totalQuantity: 900 })).success).toBe(true);
    expect(RecipeUpsertRequestSchema.safeParse(recipe({ name: '  ' })).success).toBe(false);
  });

  it('needs two different serving ids', () => {
    const same = recipe({ servingIds: { one: id(20), whole: id(20) } });
    expect(RecipeUpsertRequestSchema.safeParse(same).success).toBe(false);
  });
});
