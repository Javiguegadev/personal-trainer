import type { Food } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { scalePortion, scaleQuickAdd, stepRations } from './rations';

const EGG = '11111111-1111-4111-8111-111111111111';
const food: Pick<Food, 'servings' | 'unit' | 'density'> = {
  servings: [{ id: EGG, label: '1 huevo', grams: 60 }],
  unit: 'g',
  density: null,
};
const eggs = (servings: number) => ({ kind: 'serving' as const, servingId: EGG, servings });

describe('scalePortion (spec 038 AC11)', () => {
  it('multiplies the count of a serving and the grams', () => {
    expect(scalePortion(food, eggs(2), 1.5)).toEqual(eggs(3));
    expect(scalePortion(food, { kind: 'grams', grams: 150 }, 0.5)).toEqual({
      kind: 'grams',
      grams: 75,
    });
  });

  it('goes back to the same count with a ratio', () => {
    expect(scalePortion(food, eggs(3), 1 / 1.5)).toEqual(eggs(2));
  });

  it('turns a count the log cannot hold into grams', () => {
    // Half of half an egg is under the smallest count; 0.75 × 1.5 is not a step of a quarter.
    expect(scalePortion(food, eggs(0.5), 0.5)).toEqual({ kind: 'grams', grams: 15 });
    expect(scalePortion(food, eggs(0.75), 1.5)).toEqual({ kind: 'grams', grams: 67.5 });
  });

  it('stops at the smallest amount going down', () => {
    expect(scalePortion(food, { kind: 'grams', grams: 1 }, 0.5)).toEqual({
      kind: 'grams',
      grams: 1,
    });
  });

  it('is null past 2000 g, and for a serving of another food', () => {
    expect(scalePortion(food, { kind: 'grams', grams: 500 }, 4)).toEqual({
      kind: 'grams',
      grams: 2000,
    });
    expect(scalePortion(food, { kind: 'grams', grams: 500 }, 4.5)).toBeNull();
    expect(scalePortion({ ...food, servings: [] }, eggs(1), 2)).toBeNull();
  });
});

describe('scaleQuickAdd', () => {
  it('multiplies kcal and the known macros, and stops at the limits', () => {
    const values = { label: 'Bar', kcal: 300, proteinG: 10.5, carbsG: null, fatG: 0 };
    expect(scaleQuickAdd(values, 1.5)).toEqual({
      label: 'Bar',
      kcal: 450,
      proteinG: 15.8,
      carbsG: null,
      fatG: 0,
    });
    expect(scaleQuickAdd({ ...values, kcal: 3000 }, 2)).toBeNull();
  });
});

describe('stepRations', () => {
  it('goes in halves from ½ to 5', () => {
    expect(stepRations(1, 1)).toBe(1.5);
    expect(stepRations(0.5, -1)).toBe(0.5);
    expect(stepRations(5, 1)).toBe(5);
  });
});
