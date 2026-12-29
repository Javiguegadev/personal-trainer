import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { trainingCalendar, trainingMonth } from './month';

/** A Tuesday. */
const TODAY = '2026-12-29';
const w = (daysAgo: number, minutes = 60, importPlatform: 'apple_health' | null = null) => ({
  localDate: addDays(TODAY, -daysAgo),
  minutes,
  importPlatform,
});

describe('trainingMonth (spec 042 AC5, AC6, AC16, AC17)', () => {
  it('adds up the last 30 days and the 30 before them', () => {
    const month = trainingMonth(
      [w(0, 30), w(0, 45), w(29, 60), w(30, 50), w(59, 40), w(60, 99)],
      TODAY,
      [],
    );
    expect(month).toEqual({
      current: { workouts: 3, minutes: 135, daysTrained: 2 },
      previous: { workouts: 2, minutes: 90, daysTrained: 2 },
    });
  });

  it('gives the earlier period only with a workout in its first 7 days', () => {
    expect(trainingMonth([w(1), w(52)], TODAY, [])?.previous).toBeNull();
    expect(trainingMonth([w(1), w(53)], TODAY, [])?.previous).toMatchObject({ workouts: 1 });
  });

  it('does not compare when only the current period has the workouts of a watch', () => {
    const watch = (daysAgo: number) => w(daysAgo, 60, 'apple_health');
    expect(trainingMonth([w(1), watch(2), watch(27), w(55)], TODAY, [])).toMatchObject({
      current: { workouts: 3 },
      previous: null,
    });
    expect(trainingMonth([watch(2), w(40), watch(55)], TODAY, [])?.previous).toMatchObject({
      workouts: 2,
    });
  });

  it('counts an empty month as zero, and leaves out a workout after today', () => {
    expect(trainingMonth([w(-1), w(55)], TODAY, [])).toEqual({
      current: { workouts: 0, minutes: 0, daysTrained: 0 },
      previous: { workouts: 1, minutes: 60, daysTrained: 1 },
    });
  });

  it('is hidden with ed_soft_stop and does not compare in pregnancy', () => {
    const log = [w(1), w(55)];
    expect(trainingMonth(log, TODAY, ['ed_soft_stop'])).toBeNull();
    expect(trainingMonth(log, TODAY, ['pregnancy'])).toMatchObject({
      current: { workouts: 1 },
      previous: null,
    });
  });
});

describe('trainingCalendar (spec 042 AC7)', () => {
  it('gives 5 weeks from Monday, the last one with today and the days to come', () => {
    const weeks = trainingCalendar([w(0), w(0), w(8), w(-1)], TODAY, [])!;
    expect(weeks.map((week) => week.weekStart)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
    const last = weeks.at(-1)!;
    expect(last.days.map((d) => d.trained)).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(last.days.findIndex((d) => d.isToday)).toBe(1);
    expect(last.days.filter((d) => d.future)).toHaveLength(5);
    expect(weeks.map((week) => week.daysTrained)).toEqual([0, 0, 0, 1, 1]);
  });

  it('is hidden with ed_soft_stop and stays in pregnancy', () => {
    expect(trainingCalendar([w(0)], TODAY, ['ed_soft_stop'])).toBeNull();
    expect(trainingCalendar([w(0)], TODAY, ['pregnancy'])).toHaveLength(5);
  });
});
