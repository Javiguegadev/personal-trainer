import { describe, expect, it } from 'vitest';
import { foodWeek } from './week-chart';

const item = (localDate: string, kcal: number, proteinG = 0, carbsG = 0, fatG = 0) => ({
  localDate,
  nutrients: { kcal, proteinG, carbsG, fatG, fiberG: null },
});
const DATES = ['2026-12-26', '2026-12-27', '2026-12-28'];

describe('foodWeek (spec 038 AC19)', () => {
  it('shares the kcal of an item among its macros, so the parts add up to the day', () => {
    // 40 + 40 + 90 = 170 kcal of macros in an item of 340 kcal.
    const [day] = foodWeek([item('2026-12-26', 340, 10, 10, 10)], DATES).days;
    expect(day).toEqual({
      date: '2026-12-26',
      logged: true,
      kcal: 340,
      proteinKcal: 80,
      carbsKcal: 80,
      fatKcal: 180,
      otherKcal: 0,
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
