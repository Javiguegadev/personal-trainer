import type { WaterEntry, WaterFoodDrink } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  currentFoodDrinks,
  foodLogDrinks,
  mealItemDrinkMl,
  waterCardView,
  waterCaution,
  waterTotals,
  type WaterMealItem,
} from './totals';

const at = (time: string) => `2026-12-14T${time}:00.000+01:00`;
const entry = (ml: number, time: string): Pick<WaterEntry, 'ml' | 'drankAt'> => ({
  ml,
  drankAt: at(time),
});

const item = (over: Partial<WaterMealItem> = {}): WaterMealItem => ({
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  mealType: 'breakfast',
  label: 'Café con leche',
  grams: 200,
  unit: 'ml',
  ...over,
});

const drink = (over: Partial<WaterFoodDrink> = {}): WaterFoodDrink => ({
  mealItemId: 'a1b2c3d4-0000-4000-8000-000000000001',
  mealType: 'breakfast',
  label: 'Café con leche',
  ml: 200,
  ...over,
});

describe('drinks of the food log (spec 023 AC6)', () => {
  it('counts an item in ml, never one in g or a quick add', () => {
    expect(mealItemDrinkMl({ grams: 250, unit: 'ml' })).toBe(250);
    expect(mealItemDrinkMl({ grams: 333.4, unit: 'ml' })).toBe(333);
    expect(mealItemDrinkMl({ grams: 120, unit: 'g' })).toBeNull();
    expect(mealItemDrinkMl({ grams: null, unit: 'ml' })).toBeNull();
  });

  it('leaves the alcoholic drinks out', () => {
    const beer = item({ id: 'a1b2c3d4-0000-4000-8000-000000000002', label: 'Cerveza' });
    const bread = item({ id: 'a1b2c3d4-0000-4000-8000-000000000003', unit: 'g', grams: 60 });
    expect(foodLogDrinks([item(), beer, bread], (i) => i.id === beer.id)).toEqual([drink()]);
  });

  it('drops a meal item deleted offline and reads one changed offline (D6)', () => {
    const juice = drink({ mealItemId: 'a1b2c3d4-0000-4000-8000-000000000004', ml: 250 });
    const live = [{ id: juice.mealItemId, grams: 330, unit: 'ml' as const }];
    expect(currentFoodDrinks([drink(), juice], live)).toEqual([{ ...juice, ml: 330 }]);
  });

  it('keeps the API drinks while the food log is not in the cache', () => {
    expect(currentFoodDrinks([drink()], null)).toEqual([drink()]);
  });

  it('adds the drinks to the entries in the total', () => {
    expect(waterTotals([{ ml: 250 }, { ml: 500 }], [drink(), drink({ ml: 200 })])).toEqual({
      waterMl: 750,
      foodLogMl: 400,
      totalMl: 1150,
    });
  });
});

describe('waterCaution (spec 023 AC10)', () => {
  it('is quiet for a normal day', () => {
    const day = [
      entry(250, '08:00'),
      entry(500, '10:30'),
      entry(250, '13:00'),
      entry(500, '18:00'),
    ];
    expect(waterCaution(day, 1500)).toBe(false);
  });

  it('shows above 1 L of entries within 60 minutes', () => {
    expect(
      waterCaution([entry(500, '10:00'), entry(500, '10:30'), entry(250, '11:00')], 1250),
    ).toBe(true);
    expect(waterCaution([entry(1500, '10:00')], 1500)).toBe(true);
  });

  it('does not count entries more than 60 minutes apart in one window', () => {
    expect(
      waterCaution([entry(500, '10:00'), entry(500, '10:30'), entry(250, '11:01')], 1250),
    ).toBe(false);
    expect(waterCaution([entry(1000, '10:00')], 1000)).toBe(false);
  });

  it('reads the entries in time order, whatever the list order', () => {
    expect(
      waterCaution([entry(400, '10:20'), entry(400, '09:30'), entry(400, '10:10')], 1200),
    ).toBe(true);
  });

  it('shows above 5 L counted in the day, drinks of the food log included', () => {
    expect(waterCaution([], 5001)).toBe(true);
    expect(waterCaution([], 5000)).toBe(false);
  });
});

describe('waterCardView (spec 023 AC5, AC9, AC11)', () => {
  const entries = [entry(500, '08:00'), entry(500, '12:00'), entry(500, '16:00')];

  it('fills the bar and says the target is reached, never past full', () => {
    const view = waterCardView({ entries, drinks: [drink()], target: { ml: 1600 }, flags: [] });
    expect(view).toMatchObject({
      totalMl: 1700,
      targetMl: 1600,
      fraction: 1,
      reached: true,
      caution: false,
      showsHistory: true,
    });
  });

  it('shows the share drunk before the target and what is left', () => {
    const view = waterCardView({ entries, drinks: [], target: { ml: 2000 }, flags: [] });
    expect(view.fraction).toBe(0.75);
    expect(view.reached).toBe(false);
    expect(view.leftMl).toBe(500);
  });

  it('says nothing is left once the target is reached (AC9)', () => {
    const view = waterCardView({ entries, drinks: [], target: { ml: 1500 }, flags: [] });
    expect(view).toMatchObject({ reached: true, leftMl: null });
  });

  it('with ed_soft_stop: no "Objetivo cumplido" and no history, the caution stays', () => {
    const many = [entry(800, '08:00'), entry(800, '08:30')];
    const view = waterCardView({
      entries: many,
      drinks: [],
      target: { ml: 1600 },
      flags: ['ed_soft_stop'],
    });
    expect(view).toMatchObject({
      reached: false,
      showsHistory: false,
      caution: true,
      leftMl: null,
    });
    expect(view.targetMl).toBe(1600);
  });

  it('has no bar without a number (AC3)', () => {
    const view = waterCardView({ entries, drinks: [], target: { ml: null }, flags: [] });
    expect(view).toMatchObject({ fraction: 0, reached: false, targetMl: null, leftMl: null });
  });
});
