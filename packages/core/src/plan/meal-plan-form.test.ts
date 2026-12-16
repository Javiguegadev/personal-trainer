import { MEAL_PLAN_LIMITS } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { planHorizon } from './horizon';
import { mealPlanDayChoices, mealPlanDays, togglePlanDay } from './meal-plan-form';

// Wednesday 2026-12-16: the week runs Monday 14 to Sunday 20.
const WEDNESDAY = '2026-12-16';

describe('mealPlanDayChoices (spec 025 AC4)', () => {
  it('offers the rest of this week from today, and next week Monday to Sunday', () => {
    const choices = mealPlanDayChoices(WEDNESDAY);
    expect(choices.restOfWeek).toEqual([
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(choices.nextWeek).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
  });

  it('on a Sunday the rest of the week is today alone', () => {
    expect(mealPlanDayChoices('2026-12-20').restOfWeek).toEqual(['2026-12-20']);
  });

  it('picks from today to the end of the plan horizon (spec 013 AC1)', () => {
    const { pickable } = mealPlanDayChoices(WEDNESDAY);
    const { from, to } = planHorizon(WEDNESDAY);
    expect(pickable[0]).toBe(from);
    expect(pickable.at(-1)).toBe(to);
    expect(new Set(pickable).size).toBe(pickable.length);
  });
});

describe('togglePlanDay', () => {
  it('adds a day in date order and removes it again', () => {
    const picked = togglePlanDay(['2026-12-18'], '2026-12-16');
    expect(picked).toEqual(['2026-12-16', '2026-12-18']);
    expect(togglePlanDay(picked, '2026-12-18')).toEqual(['2026-12-16']);
  });

  it(`keeps at most ${MEAL_PLAN_LIMITS.daysMax} days: an eighth is not added`, () => {
    const week = mealPlanDayChoices(WEDNESDAY).nextWeek;
    expect(togglePlanDay(week, '2026-12-28')).toBe(week);
  });
});

describe('mealPlanDays', () => {
  const choices = mealPlanDayChoices(WEDNESDAY);

  it('gives the days of the chosen option', () => {
    expect(mealPlanDays('rest_of_week', [], choices)).toEqual(choices.restOfWeek);
    expect(mealPlanDays('next_week', [], choices)).toEqual(choices.nextWeek);
    expect(mealPlanDays('pick', ['2026-12-24', '2026-12-17'], choices)).toEqual([
      '2026-12-17',
      '2026-12-24',
    ]);
  });

  it('drops picked days outside the horizon (a day that passed while the form was open)', () => {
    expect(mealPlanDays('pick', ['2026-12-15', '2026-12-17'], choices)).toEqual(['2026-12-17']);
  });
});
