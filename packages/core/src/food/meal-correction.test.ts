import {
  CATALOG_FOOD_FIELDS,
  type Food,
  type MealCorrectionOperation,
  type MealCorrectionReading,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { mealCorrection, type CorrectionRow } from './meal-correction';

const EGG = '11111111-1111-4111-8111-111111111111';
const SLICE = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const make = (n: number, name: string, servings: Food['servings'], kcal = 150): Food => ({
  id: id(n),
  key: name,
  name,
  per100g: { kcal, proteinG: 10, carbsG: 10, fatG: 5, fiberG: null },
  servings,
  source: 'test',
  ...CATALOG_FOOD_FIELDS,
});
const egg = make(1, 'Huevo', [{ id: EGG, label: '1 huevo', grams: 60 }]);
const bread = make(2, 'Pan', [{ id: SLICE, label: '1 rebanada', grams: 30 }]);
const turkey = make(3, 'Pavo', []);
const rows: CorrectionRow[] = [
  {
    key: 'a',
    food: egg,
    portion: { kind: 'serving', servingId: EGG, servings: 1 },
    mention: 'huevo',
    quantityAssumed: false,
    confidence: 'high',
  },
  {
    key: 'b',
    food: bread,
    portion: { kind: 'grams', grams: 40 },
    mention: 'pan',
    quantityAssumed: false,
    confidence: 'high',
  },
];
const candidates = new Map([egg, bread, turkey].map((f) => [f.id, f]));

const op = (over: Partial<MealCorrectionOperation>): MealCorrectionOperation => ({
  action: 'set_portion',
  row: 'a',
  mention: 'dos huevos',
  foodId: null,
  servingId: null,
  servings: null,
  grams: null,
  factor: null,
  estimated: false,
  ...over,
});
const correct = (...operations: MealCorrectionOperation[]) =>
  mealCorrection({ status: 'ok', operations } satisfies MealCorrectionReading, rows, candidates);

describe('mealCorrection (spec 038 AC14, AC15)', () => {
  it('"eran dos huevos, sin pan": one row changes its count and the other goes', () => {
    expect(
      correct(
        op({ servingId: EGG, servings: 2 }),
        op({ action: 'remove', row: 'b', mention: 'sin pan' }),
      ),
    ).toEqual({
      status: 'ok',
      changes: [
        {
          kind: 'update',
          key: 'a',
          item: {
            food: egg,
            portion: { kind: 'serving', servingId: EGG, servings: 2 },
            mention: 'huevo',
            confidence: 'high',
            quantityAssumed: false,
            inferred: false,
          },
        },
        { kind: 'remove', key: 'b' },
      ],
      unresolved: [],
    });
  });

  it('computes "el doble" from the portion of the row', () => {
    const result = correct(op({ row: 'b', factor: 2 }));
    expect(result.status === 'ok' && result.changes[0]).toMatchObject({
      key: 'b',
      item: { portion: { kind: 'grams', grams: 80 } },
    });
  });

  it('swaps a food keeping its quantity, or takes the one said', () => {
    const swap = { action: 'swap' as const, row: 'b', mention: 'pavo', foodId: turkey.id };
    const kept = correct(op(swap));
    expect(kept.status === 'ok' && kept.changes[0]).toMatchObject({
      kind: 'update',
      item: { food: turkey, portion: { kind: 'grams', grams: 40 }, mention: 'pavo' },
    });
    const said = correct(op({ ...swap, grams: 120 }));
    expect(said.status === 'ok' && said.changes[0]).toMatchObject({
      item: { portion: { kind: 'grams', grams: 120 } },
    });
  });

  it('adds a food, with its usual serving as assumed when no quantity was said', () => {
    const result = correct(op({ action: 'add', row: null, mention: 'pan', foodId: bread.id }));
    expect(result.status === 'ok' && result.changes[0]).toMatchObject({
      kind: 'add',
      item: {
        portion: { kind: 'serving', servingId: SLICE, servings: 1 },
        quantityAssumed: true,
      },
    });
  });

  it('leaves the row and lists the words when the new food was not found', () => {
    expect(
      correct(op({ action: 'swap', row: 'b', mention: 'pan de mi abuela', foodId: id(9) })),
    ).toEqual({
      status: 'ok',
      changes: [],
      unresolved: [{ mention: 'pan de mi abuela', replaces: 'b' }],
    });
  });

  it('drops an unknown row, a second change of a row, a zero factor and a portion too large', () => {
    expect(correct(op({ row: 'z', action: 'remove' }))).toEqual({ status: 'no_change' });
    expect(correct(op({ factor: 0 }))).toEqual({ status: 'no_change' });
    expect(correct(op({ factor: 100 }))).toEqual({ status: 'no_change' });
    const twice = correct(op({ action: 'remove' }), op({ servingId: EGG, servings: 3 }));
    expect(twice.status === 'ok' && twice.changes).toEqual([{ kind: 'remove', key: 'a' }]);
  });

  it('says no change for a sentence that asks for none, or for what is already there', () => {
    expect(mealCorrection({ status: 'no_change', operations: [] }, rows, candidates)).toEqual({
      status: 'no_change',
    });
    expect(correct(op({ servingId: EGG, servings: 1 }))).toEqual({ status: 'no_change' });
  });

  it('applies a factor to the new food of a swap', () => {
    const swap = { action: 'swap' as const, row: 'b', mention: 'pavo', factor: 0.5 };
    const other = correct(op({ ...swap, foodId: turkey.id }));
    expect(other.status === 'ok' && other.changes[0]).toMatchObject({
      item: { food: turkey, portion: { kind: 'grams', grams: 20 } },
    });
    const same = correct(op({ ...swap, foodId: bread.id }));
    expect(same.status === 'ok' && same.changes[0]).toMatchObject({
      item: { food: bread, portion: { kind: 'grams', grams: 20 } },
    });
  });

  it('keeps "cantidad supuesta" until a quantity is said', () => {
    const unsure = rows.map((r) => ({ ...r, quantityAssumed: true, confidence: 'low' as const }));
    const on = (o: MealCorrectionOperation) => {
      const result = mealCorrection({ status: 'ok', operations: [o] }, unsure, candidates);
      return result.status === 'ok' ? result.changes[0] : null;
    };
    const marks = { quantityAssumed: true, confidence: 'low' };
    expect(on(op({ row: 'b', factor: 2 }))).toMatchObject({ item: marks });
    expect(on(op({ action: 'swap', row: 'b', foodId: turkey.id }))).toMatchObject({ item: marks });
    // Said, even if it is what the draft had supposed.
    expect(on(op({ row: 'b', grams: 40 }))).toMatchObject({
      item: { quantityAssumed: false, confidence: 'high' },
    });
    const vague = correct(op({ row: 'b', factor: 0.67, estimated: true }));
    expect(vague.status === 'ok' && vague.changes[0]).toMatchObject({
      item: { quantityAssumed: true },
    });
  });

  it('never rounds a quarter up, and drops zero and what the log cannot take', () => {
    const quarter = correct(op({ servingId: EGG, servings: 0.25 }));
    expect(quarter.status === 'ok' && quarter.changes[0]).toMatchObject({
      item: { portion: { kind: 'grams', grams: 15 } },
    });
    const more = correct(op({ servingId: EGG, servings: 1.25 }));
    expect(more.status === 'ok' && more.changes[0]).toMatchObject({
      item: { portion: { kind: 'serving', servings: 1.25 } },
    });
    for (const bad of [{ servingId: EGG, servings: 0 }, { grams: 0 }, { grams: 2500 }]) {
      expect(correct(op(bad))).toEqual({ status: 'no_change' });
    }
    expect(correct(op({ servingId: EGG, servings: 40 }))).toEqual({ status: 'no_change' });
  });

  it('marks an implausible portion to check', () => {
    const result = correct(op({ servingId: EGG, servings: 15 }));
    expect(result.status === 'ok' && result.changes[0]).toMatchObject({
      item: { confidence: 'low' },
    });
  });

  it('never goes past the items of a draft', () => {
    const full = Array.from({ length: 15 }, (_, i) => ({ ...rows[0]!, key: `k${i}` }));
    const add = op({ action: 'add', row: null, mention: 'pan', foodId: bread.id });
    expect(mealCorrection({ status: 'ok', operations: [add] }, full, candidates)).toEqual({
      status: 'no_change',
    });
  });
});
