import { ACHIEVEMENTS, type AchievementCode, type SafetyFlag } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import type { ExerciseSetRow } from '../training/bests';
import { achievementsLeft, earnedAchievements, type AchievementsInput } from './achievements';

const START = '2026-01-05'; // a Monday
const day = (n: number) => addDays(START, n);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const earned = (over: Partial<AchievementsInput>) =>
  earnedAchievements({
    workoutDays: [],
    sets: [],
    loggedDays: [],
    firstRecipeOn: null,
    plannedAheadDays: [],
    challengesOn: [],
    flags: [],
    today: '2026-12-24',
    ...over,
  });
const dates = (over: Partial<AchievementsInput>) =>
  Object.fromEntries(earned(over).map((a) => [a.code, a.earnedOn])) as Partial<
    Record<AchievementCode, string>
  >;

const lift = (exerciseId: string, localDate: string, weightKg: number, n = 1): ExerciseSetRow => ({
  workoutId: `${exerciseId}-${localDate}`,
  localDate,
  startedAt: `${localDate}T10:00:00.000Z`,
  exerciseId,
  tracking: 'weight_reps',
  set: {
    setNumber: n,
    reps: 5,
    weightKg,
    durationS: null,
    distanceM: null,
  } as ExerciseSetRow['set'],
});

describe('achievementsLeft (spec 036 AC11, AC14)', () => {
  it('lists what is not reached, without what a flag stops', () => {
    const left = achievementsLeft([{ code: 'first_workout' }], []);
    expect(left).toHaveLength(Object.keys(ACHIEVEMENTS).length - 1);
    expect(left).not.toContain('first_workout');
    const areas = (flag: SafetyFlag) => [
      ...new Set(achievementsLeft([], [flag]).map((code) => ACHIEVEMENTS[code].area)),
    ];
    expect(areas('pregnancy')).toEqual(['constancy', 'kitchen', 'challenges']);
    expect(areas('low_bmi')).toEqual(['kitchen', 'challenges']);
  });
});

describe('earnedAchievements (spec 036 AC9)', () => {
  it('has nothing for an empty history', () => {
    expect(earned({})).toEqual([]);
  });

  it('counts days with a workout, not workouts', () => {
    const days = range(9).map(day);
    expect(dates({ workoutDays: [...days, ...days] })).toEqual({ first_workout: day(0) });
    expect(dates({ workoutDays: range(100).map(day) })).toEqual({
      first_workout: day(0),
      workout_days_10: day(9),
      workout_days_50: day(49),
      workout_days_100: day(99),
    });
  });

  it.each([
    'injury',
    'high_training_load',
    'low_bmi',
    'low_target_bmi',
    'pregnancy',
    'medical_condition',
  ] as SafetyFlag[])('gives none for training days nor records with %s (AC14)', (flag) => {
    const sets = [lift('a', day(0), 80), lift('a', day(3), 85)];
    expect(earned({ workoutDays: range(10).map(day), sets, flags: [flag] })).toEqual([]);
  });

  it('gives none for weeks logged with a low BMI, and the kitchen ones still', () => {
    const loggedDays = range(28).map(day);
    const input = { loggedDays, firstRecipeOn: day(1) };
    expect(dates({ ...input, flags: ['low_bmi'] })).toEqual({ first_recipe: day(1) });
    expect(dates({ ...input, flags: ['injury'] })).toHaveProperty('weeks_4');
  });

  it('a record beats an earlier session: not the first one, a tie, nor a set of the same session', () => {
    expect(dates({ sets: [lift('a', day(0), 80), lift('a', day(0), 90, 2)] })).toEqual({});
    expect(dates({ sets: [lift('a', day(0), 80), lift('a', day(3), 80)] })).toEqual({});
    expect(
      dates({ sets: [lift('a', day(7), 85), lift('a', day(0), 80), lift('a', day(9), 90)] }),
    ).toEqual({ first_record: day(7) });
  });

  it('records in five different exercises', () => {
    const sets = ['a', 'b', 'c', 'd', 'e'].flatMap((id, i) => [
      lift(id, day(i), 50),
      lift(id, day(i + 10), 55),
    ]);
    expect(dates({ sets })).toEqual({ first_record: day(10), records_5: day(14) });
    expect(dates({ sets: sets.slice(0, 8) })).toEqual({ first_record: day(10) });
  });

  it('counts weeks with four days logged in total, not in a row', () => {
    const week = (w: number, n: number) => range(n).map((d) => day(w * 7 + d));
    const loggedDays = [...week(0, 4), ...week(1, 3), ...week(2, 7), ...week(5, 4), ...week(9, 4)];
    expect(dates({ loggedDays })).toEqual({ weeks_4: day(9 * 7 + 3) });
  });

  it('the kitchen: the first recipe and a whole week planned', () => {
    expect(dates({ firstRecipeOn: day(3), plannedAheadDays: range(7).map(day) })).toEqual({
      first_recipe: day(3),
      planned_week: day(6),
    });
    // Seven days across two weeks are not a week
    expect(dates({ plannedAheadDays: range(7).map((d) => day(d + 2)) })).toEqual({});
  });

  it('a week still planned ahead waits for its Sunday', () => {
    expect(dates({ plannedAheadDays: range(7).map(day), today: day(5) })).toEqual({});
  });

  it('the challenges completed', () => {
    expect(dates({ challengesOn: [day(14), day(2), day(8), day(21), day(30)] })).toEqual({
      challenges_1: day(2),
      challenges_5: day(30),
    });
  });

  it('lists the oldest first, with the points of the catalog', () => {
    const list = earned({ firstRecipeOn: day(20), workoutDays: [day(4)] });
    expect(list.map((a) => a.code)).toEqual(['first_workout', 'first_recipe']);
    expect(list[0]!.points).toBe(ACHIEVEMENTS.first_workout.points);
  });
});
