import { UserStatsSchema, type Exercise, type UserStats } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { loggedItem, workout } from '../plan/test-fixtures';
import { coachStats, coachStatsFrom, type CoachStatsInput } from './stats';

/** A Wednesday: the week in course starts on 2026-12-21. */
const TODAY = '2026-12-23';
const MONDAY = '2026-12-21';
const SQUAT = '00000000-0000-4000-8000-000000000001';
const PULLUP = '00000000-0000-4000-8000-000000000002';

const exercise = (over: Partial<Exercise>): Exercise => ({
  id: SQUAT,
  key: 'sentadilla',
  origin: 'catalog',
  nameEs: 'Sentadilla con barra',
  nameEn: 'Barbell squat',
  synonymsEs: ['sentadilla'],
  synonymsEn: ['squat'],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['quads'],
  secondaryMuscles: ['glutes'],
  equipment: ['barbell'],
  loadAreas: ['knee'],
  popularity: 9,
  source: null,
  ...over,
});
const CATALOG = [
  exercise({}),
  exercise({
    id: PULLUP,
    key: 'dominadas',
    nameEs: 'Dominadas',
    nameEn: 'Pull-ups',
    synonymsEs: [],
    synonymsEn: [],
    tracking: 'reps',
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
  }),
];

const input = (over: Partial<CoachStatsInput> = {}): CoachStatsInput => ({
  today: TODAY,
  locale: 'es',
  units: 'metric',
  flags: [],
  mealItems: [],
  workouts: [],
  weights: [],
  checkins: [],
  targets: { kcal: 2200, proteinG: 140, carbsG: 250, fatG: 70, fiberG: 30 },
  catalog: CATALOG,
  bests: [],
  ...over,
});

/** The Monday `n` weeks before the week in course. */
const week = (n: number) => addDays(MONDAY, -7 * n);
const days = (monday: string, count: number) =>
  Array.from({ length: count }, (_, i) => addDays(monday, i));

/** A day logged in two meals. */
const eaten = (localDate: string, kcal: number, proteinG = 100, fiberG: number | null = 20) =>
  (['lunch', 'dinner'] as const).map((mealType) =>
    loggedItem({
      localDate,
      mealType,
      nutrients: {
        kcal: kcal / 2,
        proteinG: proteinG / 2,
        carbsG: 100,
        fatG: 30,
        fiberG: fiberG === null ? null : fiberG / 2,
      },
    }),
  );
const set = (weightKg: number | null, reps: number, setNumber = 1) => ({
  setNumber,
  weightKg,
  reps,
  durationS: null,
  distanceM: null,
  restS: null,
});
const session = (localDate: string, sets = [set(100, 5)], over = {}) =>
  workout({
    localDate,
    minutes: 60,
    exercises: [{ exerciseId: SQUAT, label: 'x', tracking: 'weight_reps', sets }],
    ...over,
  });

function stats<T extends UserStats['topic']>(
  topic: T,
  over: Partial<CoachStatsInput>,
  request: { weeks?: number; exercise?: string } = {},
): Extract<UserStats, { topic: T }> {
  const result = coachStats({ topic, ...request }, input(over));
  // Every answer is what the contract says.
  expect(UserStatsSchema.parse(result)).toEqual(result);
  return result as Extract<UserStats, { topic: T }>;
}

describe('coachStats: weeks (AC6)', () => {
  it('reads 12 ISO weeks, the one in course last', () => {
    expect(coachStatsFrom(TODAY)).toBe(week(11));
    const mealItems = [1, 2].flatMap((n) => days(week(n), 7).flatMap((d) => eaten(d, 2000)));
    const { weeks } = stats('food', { mealItems });
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toMatchObject({ weekStart: week(11), current: false });
    expect(weeks[11]).toMatchObject({ weekStart: MONDAY, current: true });
  });

  it('widens a request too short to compare anything', () => {
    const mealItems = [1, 2].flatMap((n) => days(week(n), 7).flatMap((d) => eaten(d, 2000)));
    expect(stats('food', { mealItems }, { weeks: 1 }).weeks).toHaveLength(3);
  });

  it('gives the same output for the same input in another order', () => {
    const mealItems = [1, 2, 3].flatMap((n) => days(week(n), 5).flatMap((d) => eaten(d, 1900 + n)));
    expect(stats('food', { mealItems: [...mealItems].reverse() })).toEqual(
      stats('food', { mealItems }),
    );
  });
});

describe('coachStats: food', () => {
  it('compares the first and last 4 weeks, computed', () => {
    const mealItems = Array.from({ length: 10 }, (_, i) => i + 1).flatMap((n) =>
      days(week(n), 7).flatMap((d) => eaten(d, n > 5 ? 2000 : 2300, n > 5 ? 90 : 120)),
    );
    const food = stats('food', { mealItems });
    expect(food.comparison).toMatchObject({
      blockWeeks: 4,
      weeksApart: 6,
      first: { kcal: 2000, proteinG: 90 },
      last: { kcal: 2300, proteinG: 120 },
      change: { kcal: 300, proteinG: 30, fiberG: 0 },
    });
    expect(food.currentTargets?.kcal).toBe(2200);
  });

  it('marks a week with fewer than 4 days as incomplete and leaves it out', () => {
    const mealItems = [
      ...days(week(3), 4).flatMap((d) => eaten(d, 2000)),
      ...days(week(2), 3).flatMap((d) => eaten(d, 1500)),
      ...days(week(1), 7).flatMap((d) => eaten(d, 2100)),
    ];
    const food = stats('food', { mealItems }, { weeks: 4 });
    expect(food.weeks.map((w) => w.complete)).toEqual([true, false, true, false]);
    expect(food.weeks[1]).toMatchObject({ daysLogged: 3, average: null });
    expect(food.weeks[3]!.average).toBeNull();
    expect(food.comparison).toMatchObject({ blockWeeks: 1, weeksApart: 2, change: { kcal: 100 } });
  });

  it('never counts today, which is not finished, nor a later day', () => {
    const mealItems = [
      ...[1, 2].flatMap((n) => days(week(n), 7).flatMap((d) => eaten(d, 2000))),
      ...eaten(TODAY, 2000),
      ...eaten(addDays(TODAY, 1), 2000),
    ];
    expect(stats('food', { mealItems }).weeks.at(-1)).toMatchObject({ daysLogged: 0 });
  });

  it('says there is not enough with one usable week, without rows', () => {
    const mealItems = days(week(1), 7).flatMap((d) => eaten(d, 2000));
    expect(stats('food', { mealItems })).toEqual({
      topic: 'food',
      status: 'not_enough',
      weeks: [],
      currentTargets: null,
      comparison: null,
    });
  });

  it('counts only the days logged in full: a forgotten meal is not eating little', () => {
    const breakfasts = days(week(1), 7).flatMap((d) => eaten(d, 2000).slice(0, 1));
    const thin = days(week(1), 7).flatMap((d) => eaten(d, 700));
    const before = [2, 3].flatMap((n) => days(week(n), 7).flatMap((d) => eaten(d, 2000)));
    for (const last of [breakfasts, thin]) {
      const food = stats('food', { mealItems: [...before, ...last] });
      expect(food.weeks.at(-2)).toMatchObject({ daysLogged: 0, complete: false, average: null });
      expect(food.comparison?.change.kcal).toBe(0);
    }
  });

  it('says nothing of the fibre when much of the food has no value for it', () => {
    const mealItems = [2, 1].flatMap((n) =>
      days(week(n), 7).flatMap((d) => eaten(d, 2000, 100, n === 1 ? null : 30)),
    );
    const food = stats('food', { mealItems });
    expect(food.comparison?.first.fiberG).toBe(30);
    expect(food.comparison?.last.fiberG).toBeNull();
    expect(food.comparison?.change.fiberG).toBeNull();
  });

  it('leaves out the logged kcal for a minor and a low BMI (AC7)', () => {
    const mealItems = [1, 2].flatMap((n) => days(week(n), 7).flatMap((d) => eaten(d, 2000 + n)));
    for (const flag of ['teen_limited', 'low_bmi'] as const) {
      const { comparison, weeks } = stats('food', { mealItems, flags: [flag] });
      expect(comparison).toMatchObject({
        first: { kcal: null },
        last: { kcal: null },
        change: { kcal: null, proteinG: 0 },
      });
      expect(weeks.every((w) => w.average === null || w.average.kcal === null)).toBe(true);
    }
  });
});

describe('coachStats: weight', () => {
  const weights = [1, 2, 3, 4].flatMap((n) =>
    days(week(n), 3).map((localDate) => ({ localDate, weightKg: 80 + n * 0.5 })),
  );

  it('averages the weeks with 3 readings and subtracts what it shows', () => {
    const result = stats('weight', { weights: [...weights, { localDate: MONDAY, weightKg: 70 }] });
    expect(result.weeks.at(-1)!.average).toBeNull();
    expect(result.fastLoss).toBe(false);
    expect(result.comparison).toEqual({
      blockWeeks: 2,
      weeksApart: 2,
      changePerWeek: { value: -0.5, unit: 'kg' },
      first: { value: 81.8, unit: 'kg' },
      last: { value: 80.8, unit: 'kg' },
      change: { value: -1, unit: 'kg' },
    });
  });

  it('flags a fast loss with the rule of the app', () => {
    const falling = Array.from({ length: 14 }, (_, i) => ({
      localDate: addDays(TODAY, -i),
      weightKg: 80 + i * 0.3,
    }));
    expect(stats('weight', { weights: falling }).fastLoss).toBe(true);
  });

  it('speaks pounds', () => {
    const { comparison } = stats('weight', { weights, units: 'imperial' });
    expect(comparison?.first.unit).toBe('lb');
    expect(comparison?.change.value).toBeCloseTo(comparison!.last.value - comparison!.first.value);
  });

  it('is not available to a minor, a low BMI or with the trend hidden (AC7)', () => {
    for (const flag of ['teen_limited', 'low_bmi', 'low_target_bmi'] as const) {
      expect(stats('weight', { weights, flags: [flag] })).toEqual({
        topic: 'weight',
        status: 'not_available',
        weeks: [],
        comparison: null,
        fastLoss: false,
      });
    }
  });
});

describe('coachStats: training', () => {
  it('counts from the first workout, a gap as zero, and never compares the week in course', () => {
    const workouts = [
      session(week(4), [set(100, 5), set(100, 5, 2)], { sessionRpe: 7 }),
      session(week(3)),
      // Week 2 has none.
      session(week(1), undefined, { sessionRpe: 8 }),
      session(addDays(week(1), 2), undefined, { sessionRpe: 9 }),
      session(MONDAY),
    ];
    const result = stats('training', { workouts });
    expect(result.weeks.map((w) => w.workouts)).toEqual([1, 1, 0, 2, 1]);
    expect(result.weeks.map((w) => w.meanRpe)).toEqual([7, null, null, 8.5, null]);
    expect(result.comparison).toEqual({
      blockWeeks: 2,
      weeksApart: 2,
      first: { workouts: 1, minutes: 60 },
      last: { workouts: 1, minutes: 60 },
      change: { workouts: 0, minutes: 0 },
    });
    // 3 sets in the first two weeks, 2 in the last two; a secondary muscle counts half.
    expect(result.muscles.filter((m) => m.firstSets > 0)).toEqual([
      { muscle: 'quads', firstSets: 1.5, lastSets: 1, change: -0.5 },
      { muscle: 'glutes', firstSets: 0.8, lastSets: 0.5, change: -0.3 },
    ]);
  });

  it('keeps the muscles without sets and the sets it cannot place', () => {
    const own = [
      { exerciseId: null, label: 'x', tracking: 'reps' as const, sets: [set(null, 10)] },
    ];
    const workouts = [session(week(2)), session(week(1), undefined, { exercises: own })];
    const result = stats('training', { workouts });
    expect(result.muscles).toHaveLength(11);
    expect(result.muscles).toContainEqual({
      muscle: 'hamstrings',
      firstSets: 0,
      lastSets: 0,
      change: 0,
    });
    expect(result.uncountedSets).toBe(1);
  });

  it('counts a gap at the start of a short request when the log is older', () => {
    const workouts = [session(week(8)), session(week(2)), session(week(1))];
    expect(stats('training', { workouts }, { weeks: 4 }).weeks.map((w) => w.workouts)).toEqual([
      0, 1, 1, 0,
    ]);
  });

  it('names the exercises in most sessions, first the most logged (D27)', () => {
    const [squat] = session(MONDAY).exercises;
    const other = CATALOG.find((e) => e.id !== squat!.exerciseId)!;
    const both = [squat!, squat!, { ...squat!, exerciseId: other.id }];
    const unknown = [{ ...squat!, exerciseId: null }];
    const workouts = [
      session(week(2)),
      session(week(1), undefined, { exercises: both }),
      session(MONDAY, undefined, { exercises: unknown }),
    ];
    const name = (id: string | null) => CATALOG.find((e) => e.id === id)!.nameEs;
    expect(stats('training', { workouts }).topExercises).toEqual([
      name(squat!.exerciseId),
      name(other.id),
    ]);
  });

  it('is not enough without two finished weeks', () => {
    expect(stats('training', { workouts: [session(week(1)), session(MONDAY)] }).status).toBe(
      'not_enough',
    );
    expect(stats('training', {}).status).toBe('not_enough');
  });
});

describe('coachStats: sleep', () => {
  it('averages the nights, counts the short ones and the days with high stress', () => {
    const checkins = [2, 1].flatMap((n) =>
      days(week(n), 4).map((localDate, i) => ({
        localDate,
        sleepMinutes: i === 0 ? 330 : 450,
        stress: i < n ? ('high' as const) : null,
      })),
    );
    const result = stats('sleep', { checkins }, { weeks: 3 });
    expect(result.weeks[0]).toMatchObject({
      nights: 4,
      averageMinutes: 420,
      poorSleepDays: 1,
      highStressDays: 2,
    });
    expect(result.comparison?.change).toEqual({ averageMinutes: 0 });
    expect(stats('sleep', { checkins: checkins.slice(0, 7) }).status).toBe('not_enough');
  });
});

describe('coachStats: one exercise', () => {
  const workouts = [
    session(week(3), [set(100, 5), set(90, 8, 2)]),
    session(week(1), [set(110, 5)]),
  ];

  it('gives the best set, the estimated 1RM and the record of the whole history', () => {
    const bests = [
      { exerciseId: SQUAT, bests: { oneRepMaxKg: { value: 140, localDate: '2025-01-01' } } },
    ];
    const result = stats('exercise', { workouts, bests }, { exercise: 'sentadilla', weeks: 4 });
    expect(result.name).toBe('Sentadilla con barra');
    expect(result.weeks.map((w) => w.sessions)).toEqual([1, 0, 1, 0]);
    expect(result.weeks[0]).toMatchObject({
      best: { weight: { value: 100, unit: 'kg' }, reps: 5 },
      oneRepMax: { value: 116.5 },
    });
    expect(result.weeks[1]).toMatchObject({ best: null, oneRepMax: null });
    expect(result.comparison?.change).toEqual({ value: 12, unit: 'kg' });
    expect(result.recordOneRepMax).toEqual({ value: 140, unit: 'kg' });
  });

  it('orders the sets of a week without the 12-rep limit of the 1RM', () => {
    const high = [3, 1].map((n) => session(week(n), [set(20, 10), set(60, 15, 2)]));
    const result = stats('exercise', { workouts: high }, { exercise: 'sentadilla' });
    expect(result.weeks.at(-2)!.best).toMatchObject({ weight: { value: 60 }, reps: 15 });
  });

  it('never estimates a 1RM from the extra weight of a bodyweight exercise', () => {
    const pullups = [3, 1].map((n) =>
      workout({
        localDate: week(n),
        exercises: [
          { exerciseId: PULLUP, label: 'x', tracking: 'reps', sets: [set(10, 8), set(null, 12)] },
        ],
      }),
    );
    const result = stats('exercise', { workouts: pullups }, { exercise: 'dominadas' });
    expect(result).toMatchObject({ status: 'ok', comparison: null, recordOneRepMax: null });
    expect(result.weeks.every((w) => w.oneRepMax === null)).toBe(true);
    expect(result.weeks.at(-2)!.best).toMatchObject({ weight: null, reps: 12 });
  });

  it('says so when the exercise is not in the log, and when it was done in one week', () => {
    expect(stats('exercise', { workouts }, { exercise: 'dominadas' })).toMatchObject({
      status: 'not_available',
      name: null,
    });
    expect(
      stats('exercise', { workouts: workouts.slice(0, 1) }, { exercise: 'squat' }),
    ).toMatchObject({ status: 'not_enough', name: 'Sentadilla con barra', weeks: [] });
  });
});

describe('coachStats: profiles the coach does not answer (AC4)', () => {
  it('gives no topic at all', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as const) {
      for (const topic of ['food', 'weight', 'training', 'sleep', 'exercise'] as const) {
        const result = stats(topic, { flags: [flag] }, { exercise: 'sentadilla' });
        expect(result).toMatchObject({ status: 'not_available', weeks: [], comparison: null });
      }
    }
  });
});
