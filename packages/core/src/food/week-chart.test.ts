import { describe, expect, it } from 'vitest';
import { foodWeek } from './week-chart';

const item = (localDate: string, kcal: number, proteinG = 0, carbsG = 0, fatG = 0) => ({
  localDate,
  nutrients: { kcal, proteinG, carbsG, fatG, fiberG: null },
});
const DATES = ['2026-12-26', '2026-12-27', '2026-12-28'];

describe('foodWeek (spec 038 AC19)', () => {
  it('shares the kcal of an item among its macros, so the parts add up to the day', () => {
    // 40 + 40 + 90 = 170 kcal of macros in an item of 187 kcal: the label's rounding.
    const [day] = foodWeek([item('2026-12-26', 187, 10, 10, 10)], DATES).days;
    expect(day).toEqual({
      date: '2026-12-26',
      logged: true,
      kcal: 187,
      proteinKcal: 44,
      carbsKcal: 44,
      fatKcal: 99,
      otherKcal: 0,
    });
  });

  it('does not turn alcohol or missing macros into protein', () => {
    // A quick add of 500 kcal with 20 g of protein and nothing else known.
    expect(foodWeek([item('2026-12-26', 500, 20)], DATES).days[0]).toMatchObject({
      kcal: 500,
      proteinKcal: 80,
      otherKcal: 420,
    });
  });

  it('keeps the kcal without macros apart, and leaves empty days out of the average', () => {
    const week = foodWeek([item('2026-12-26', 500), item('2026-12-28', 200, 50)], DATES);
    expect(week.days.map((d) => [d.logged, d.otherKcal, d.proteinKcal])).toEqual([
      [true, 500, 0],
      [false, 0, 0],
      [true, 0, 200],
    ]);
    expect(week.averageKcal).toBe(350);
    expect(foodWeek([], DATES).averageKcal).toBeNull();
  });
});
