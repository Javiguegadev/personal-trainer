import {
  ChallengeKindSchema,
  type ChallengeKind,
  type ChallengeOffer,
  type SafetyFlag,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import {
  challengeAllowed,
  challengesFrom,
  challengesPaused,
  challengesResponse,
  challengesStatus,
  challengeWeek,
  weeklyChallenges,
  type ChallengeLogs,
  type StoredChallengeWeek,
} from './challenges';

const WEEK = '2026-12-21';
const day = (n: number, monday = WEEK) => addDays(monday, n);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const weekAgo = (n: number) => addDays(WEEK, -7 * n);

const NO_LOGS: ChallengeLogs = {
  mealItems: [],
  workouts: [],
  plannedMeals: [],
  plannedWorkouts: [],
  checkins: [],
  water: [],
  targets: { kcal: 2100, proteinG: 120, fiberG: 28 },
};
const logs = (over: Partial<ChallengeLogs>): ChallengeLogs => ({ ...NO_LOGS, ...over });

const food = (localDate: string, proteinG = 60, fiberG: number | null = 10) =>
  (['breakfast', 'lunch', 'dinner'] as const).map((mealType) => ({
    localDate,
    mealType,
    nutrients: {
      kcal: 700,
      proteinG: proteinG / 3,
      carbsG: 70,
      fatG: 20,
      fiberG: fiberG === null ? null : fiberG / 3,
    },
  }));
const drank = (localDate: string, totalMl: number, targetMl: number | null = 2000) => ({
  localDate,
  totalMl,
  targetMl,
  caution: false,
});
const checkin = (
  localDate: string,
  over: Partial<ChallengeLogs['checkins'][number]> = {},
): ChallengeLogs['checkins'][number] => ({
  localDate,
  source: 'manual',
  stress: null,
  workShift: null,
  ...over,
});
const planned = (id: string, localDate: string) => ({ id, localDate, kind: 'gym' as const });
const workout = (localDate: string, plannedWorkoutId: string | null = null) => ({
  localDate,
  kind: 'gym' as const,
  plannedWorkoutId,
});
const meal = (localDate: string, daysBefore: number) => ({
  localDate,
  plannedAt: `${addDays(localDate, -daysBefore)}T10:00:00.000Z`,
});

const offer = (
  l: ChallengeLogs,
  flags: SafetyFlag[] = [],
  recentKinds: ChallengeKind[] = [],
): ChallengeOffer[] => weeklyChallenges({ weekStart: WEEK, logs: l, flags, recentKinds });
const kinds = (offers: readonly ChallengeOffer[]) => offers.map((o) => o.kind);

/** The four weeks before with `n` days each of what `make` returns. */
const before = <T>(n: number, make: (localDate: string) => T | T[], weeks = 4): T[] =>
  range(weeks).flatMap((w) => range(n).flatMap((d) => make(day(d, weekAgo(w + 1)))));

describe('weeklyChallenges (spec 036 AC1)', () => {
  it('offers a new account the three simple ones at their minimum', () => {
    expect(offer(NO_LOGS)).toEqual([
      { kind: 'log_days', usual: null, target: 3 },
      { kind: 'checkin_days', usual: null, target: 3 },
      { kind: 'plan_meals', usual: null, target: 2 },
    ]);
  });

  it('gives the same answer for the same input, and reads four weeks', () => {
    const l = logs({ checkins: before(3, (d) => checkin(d)) });
    expect(offer(l)).toEqual(offer(l));
    expect(challengesFrom(WEEK)).toBe('2026-11-23');
  });

  it.each([
    [1, 3],
    [2, 3],
    [3, 4],
    [4, 5],
  ])('check-ins: a usual of %i gives a target of %i', (usual, target) => {
    const l = logs({ checkins: before(usual, (d) => checkin(d)) });
    expect(offer(l)).toEqual([{ kind: 'checkin_days', usual, target }]);
  });

  it.each([5, 7])('offers nothing of a kind whose usual is already %i', (usual) => {
    expect(offer(logs({ checkins: before(usual, (d) => checkin(d)) }))).toEqual([]);
  });

  it('needs two weeks with data; the median takes the easier middle', () => {
    const one = logs({ checkins: before(3, (d) => checkin(d), 1) });
    expect(offer(one)[0]!.usual).toBeNull();
    const uneven = logs({
      checkins: [4, 1, 3, 2].flatMap((n, w) =>
        range(n).map((d) => checkin(day(d, weekAgo(w + 1)))),
      ),
    });
    expect(offer(uneven)).toEqual([{ kind: 'checkin_days', usual: 2, target: 3 }]);
  });

  it('counts the empty weeks as 0 once the user has started, never the ones before', () => {
    const inWeeks = (counts: number[]) =>
      logs({
        checkins: counts.flatMap((n, w) => range(n).map((d) => checkin(day(d, weekAgo(w + 1))))),
      });
    // Newest first: two weeks away after two good ones
    expect(offer(inWeeks([0, 0, 4, 4]))).toEqual([{ kind: 'checkin_days', usual: 0, target: 3 }]);
    expect(offer(inWeeks([4, 4, 0, 0]))).toEqual([{ kind: 'checkin_days', usual: 4, target: 5 }]);
  });

  it('protein: counts only days logged in full for the usual', () => {
    const mealItems = before(3, (d) => food(d, 125)).concat(
      // A lunch alone, under the target: a forgotten dinner, not a miss
      range(4).flatMap((w) => food(day(5, weekAgo(w + 1)), 50).slice(0, 1)),
    );
    expect(offer(logs({ mealItems }))).toEqual([{ kind: 'protein_days', usual: 3, target: 4 }]);
  });

  it('protein never reached still gives the minimum; no targets, no food goal but logging', () => {
    const mealItems = before(3, (d) => food(d, 60));
    expect(offer(logs({ mealItems }))).toEqual([{ kind: 'protein_days', usual: 0, target: 2 }]);
    expect(offer(logs({ mealItems, targets: null }))).toEqual([
      { kind: 'log_days', usual: 3, target: 4 },
    ]);
  });

  it('fibre: the target, and not when protein was not offered lately', () => {
    const mealItems = before(3, (d) => food(d, 60, 30));
    expect(offer(logs({ mealItems }), [], ['protein_days'])).toEqual([
      { kind: 'fiber_days', usual: 3, target: 4 },
    ]);
  });

  it('water: only days with a target; without one it is not offered', () => {
    const water = before(2, (d) => drank(d, 2100));
    expect(offer(logs({ water }))).toEqual([{ kind: 'water_days', usual: 2, target: 3 }]);
    const none = before(2, (d) => drank(d, 2100, null));
    expect(kinds(offer(logs({ water: none })))).not.toContain('water_days');
  });

  it('meals: only the ones planned before their day', () => {
    const ahead = before(3, (d) => meal(d, 1));
    expect(offer(logs({ plannedMeals: ahead }))).toEqual([
      { kind: 'plan_meals', usual: 3, target: 4 },
    ]);
    const sameDay = before(3, (d) => meal(d, 0));
    expect(offer(logs({ plannedMeals: sameDay }))[0]!.usual).toBeNull();
  });

  it('gives one per area, the kinds not offered lately first', () => {
    const l = logs({
      mealItems: before(3, (d) => food(d, 125, 30)),
      water: before(2, (d) => drank(d, 2100)),
      checkins: before(3, (d) => checkin(d)),
    });
    expect(kinds(offer(l))).toEqual(['protein_days', 'water_days']);
    expect(kinds(offer(l, [], ['protein_days', 'water_days']))).toEqual([
      'fiber_days',
      'checkin_days',
    ]);
    expect(kinds(offer(l, [], [...ChallengeKindSchema.options]))).toEqual([
      'protein_days',
      'water_days',
    ]);
  });
});

describe('plan_done never asks for more training (AC6)', () => {
  /** Four weeks with 3 sessions planned and done. */
  const past = {
    plannedWorkouts: range(4).flatMap((w) =>
      range(3).map((d) => planned(`p${w}-${d}`, day(d * 2, weekAgo(w + 1)))),
    ),
    workouts: range(4).flatMap((w) =>
      range(3).map((d) => workout(day(d * 2, weekAgo(w + 1)), `p${w}-${d}`)),
    ),
  };
  const withPlan = (n: number) =>
    logs({
      ...past,
      plannedWorkouts: [
        ...past.plannedWorkouts,
        ...range(n).map((d) => planned(`now-${d}`, day(d))),
      ],
    });

  it.each([
    [2, 2],
    [3, 3],
    [4, 4],
    [6, 4],
  ])('%i planned gives a target of %i', (n, target) => {
    expect(offer(withPlan(n))).toEqual([{ kind: 'plan_done', usual: 3, target }]);
  });

  it.each([0, 1])('is not offered with %i planned', (n) => {
    expect(offer(withPlan(n))).toEqual([]);
  });

  it('counts a session done on another day, and not one outside the plan', () => {
    const week: StoredChallengeWeek = {
      weekStart: WEEK,
      offers: [{ kind: 'plan_done', usual: 1, target: 2 }],
      chosenKind: 'plan_done',
      completedOn: null,
    };
    const l = logs({
      plannedWorkouts: [planned('a', day(0)), planned('b', day(2))],
      workouts: [workout(day(1), 'a'), workout(day(3))],
    });
    expect(challengeWeek(week, l, [], day(3)).chosen!.progress).toBe(1);
    // Logged apart, the same kind on its day: it is the planned one
    const apart = { ...l, workouts: [workout(day(1), 'a'), workout(day(2))] };
    expect(challengeWeek(week, apart, [], day(3)).completedOn).toBe(day(2));
  });
});

describe('what does not count (domain review)', () => {
  const one = (kind: ChallengeKind, target: number): StoredChallengeWeek => ({
    weekStart: WEEK,
    offers: [{ kind, usual: 1, target }],
    chosenKind: kind,
    completedOn: null,
  });

  it('sessions crammed into a day, unless they were planned for it', () => {
    const plan = [planned('a', day(0)), planned('b', day(2)), planned('c', day(6))];
    const crammed = logs({
      plannedWorkouts: plan,
      workouts: [workout(day(6), 'a'), workout(day(6), 'b'), workout(day(6), 'c')],
    });
    expect(challengeWeek(one('plan_done', 3), crammed, [], day(6)).chosen!.progress).toBe(1);
    const double = logs({
      plannedWorkouts: [planned('a', day(1)), planned('b', day(1))],
      workouts: [workout(day(1), 'a'), workout(day(1), 'b')],
    });
    expect(challengeWeek(one('plan_done', 2), double, [], day(1)).completedOn).toBe(day(1));
  });

  it('a link to a plan row deleted later: the session planned again is done', () => {
    const l = logs({
      plannedWorkouts: [planned('new', day(0))],
      workouts: [workout(day(0), 'deleted')],
    });
    expect(challengeWeek(one('plan_done', 2), l, [], day(1)).chosen!.progress).toBe(1);
  });

  it('a day with the water caution', () => {
    const water = [drank(day(0), 2100), { ...drank(day(1), 6000), caution: true }];
    expect(challengeWeek(one('water_days', 2), logs({ water }), [], day(1)).chosen!.progress).toBe(
      1,
    );
  });

  it('a completion never has a future date', () => {
    const l = logs({ plannedMeals: [meal(day(1), 2), meal(day(3), 3)] });
    expect(challengeWeek(one('plan_meals', 2), l, [], day(0)).completedOn).toBe(day(0));
  });

  it('a log that arrives after the end of the next week (AC8)', () => {
    const l = logs({ checkins: range(3).map((d) => checkin(day(d))) });
    expect(challengeWeek(one('checkin_days', 3), l, [], day(13)).completedOn).toBe(day(2));
    expect(challengeWeek(one('checkin_days', 3), l, [], day(14)).completedOn).toBeNull();
  });
});

describe('challengesResponse (AC10, AC12)', () => {
  const row = (weekStart: string, completedOn: string | null, seen = false) => ({
    weekStart,
    offers: [{ kind: 'checkin_days' as const, usual: 2, target: 3 }],
    chosenKind: 'checkin_days' as const,
    completedOn,
    points: completedOn ? 20 : 0,
    seen,
  });
  const week = { weekStart: WEEK, offers: [], chosen: null, completedOn: null };
  const got = (
    code: 'first_workout' | 'first_recipe' | 'weeks_4',
    earnedOn: string,
    seen = false,
  ) => ({
    code,
    earnedOn,
    points: 10,
    seen,
  });

  it('adds the points, and tells once what is new', () => {
    const response = challengesResponse(
      week,
      [row(WEEK, day(2)), row(weekAgo(1), weekAgo(1), true), row(weekAgo(2), null)],
      [
        got('first_recipe', day(1)),
        got('first_workout', '2026-03-01'),
        got('weeks_4', day(0), true),
      ],
      day(3),
    );
    expect(response.points).toBe(70);
    expect(response.achievements.map((a) => a.code)).toEqual([
      'first_workout',
      'weeks_4',
      'first_recipe',
    ]);
    expect(response.unseen).toEqual({
      challenges: [{ weekStart: WEEK, kind: 'checkin_days', target: 3, points: 20 }],
      achievements: ['first_recipe'],
      recognised: ['first_workout'],
    });
  });

  it('does not celebrate what was reached while a rule or the switch kept them away', () => {
    const rows = [row(weekAgo(10), null)];
    const old = [got('first_workout', weekAgo(3))];
    expect(challengesResponse(week, rows, old, day(0)).unseen.recognised).toEqual([
      'first_workout',
    ]);
    // The week a rule is lifted
    const recent = [got('first_workout', day(0))];
    expect(challengesResponse(null, rows, recent, day(1)).unseen).toMatchObject({
      achievements: [],
      recognised: ['first_workout'],
    });
    expect(challengesResponse(week, rows, recent, day(1)).unseen.achievements).toHaveLength(1);
  });
});

describe('challengeWeek', () => {
  const week = (over: Partial<StoredChallengeWeek> = {}): StoredChallengeWeek => ({
    weekStart: WEEK,
    offers: [
      { kind: 'checkin_days', usual: 2, target: 3 },
      { kind: 'plan_meals', usual: 1, target: 2 },
    ],
    chosenKind: 'checkin_days',
    completedOn: null,
    ...over,
  });
  const days = (n: number) => logs({ checkins: range(n).map((d) => checkin(day(d))) });

  it('counts the days before choosing, and completes on the day it is reached (AC7)', () => {
    expect(challengeWeek(week(), days(2), [], day(2))).toMatchObject({
      chosen: { progress: 2, target: 3 },
      completedOn: null,
    });
    expect(challengeWeek(week(), days(5), [], day(5))).toMatchObject({
      chosen: { progress: 3, target: 3 },
      completedOn: day(2),
    });
  });

  it('stays completed when the logs go (AC7)', () => {
    expect(challengeWeek(week({ completedOn: day(2) }), NO_LOGS, [], day(5))).toMatchObject({
      chosen: { progress: 3 },
      completedOn: day(2),
    });
  });

  it('counts a log of the week that arrives late (AC8)', () => {
    expect(challengeWeek(week(), days(3), [], day(9)).completedOn).toBe(day(2));
  });

  it('does not count a night read from the phone, but one with the stress answered', () => {
    const l = logs({
      checkins: [
        checkin(day(0), { source: 'health_import' }),
        checkin(day(1), { source: 'health_import', stress: 'low' }),
      ],
    });
    expect(challengeWeek(week(), l, [], day(2)).chosen!.progress).toBe(1);
  });

  it('is available while it fits in the days left (AC4)', () => {
    const available = (l: ChallengeLogs, today: string) =>
      challengeWeek(week({ chosenKind: null }), l, [], today).offers.map((o) => o.available);
    expect(available(NO_LOGS, day(0))).toEqual([true, true]);
    // Friday: three check-ins and two meals from tomorrow on
    expect(available(NO_LOGS, day(4))).toEqual([true, true]);
    expect(available(NO_LOGS, day(5))).toEqual([false, false]);
    // Reached already
    expect(available(days(3), day(3))).toEqual([false, true]);
    // Today already counts: one more needs another day
    expect(available(logs({ checkins: [checkin(day(5)), checkin(day(6))] }), day(6))[0]).toBe(
      false,
    );
  });

  it('plan_done needs enough sessions still planned', () => {
    const w = week({ offers: [{ kind: 'plan_done', usual: 2, target: 3 }], chosenKind: null });
    const l = (n: number) =>
      logs({ plannedWorkouts: range(n).map((d) => planned(`p${d}`, day(d))) });
    expect(challengeWeek(w, l(3), [], day(0)).offers[0]!.available).toBe(true);
    expect(challengeWeek(w, l(2), [], day(0)).offers[0]!.available).toBe(false);
  });

  it('drops a chosen kind the flags no longer allow, but never a completed one (AC14)', () => {
    const w = week({
      offers: [{ kind: 'fiber_days', usual: 2, target: 3 }],
      chosenKind: 'fiber_days',
    });
    expect(challengeWeek(w, NO_LOGS, ['low_bmi'], day(1))).toMatchObject({
      offers: [],
      chosen: null,
      completedOn: null,
    });
    expect(
      challengeWeek({ ...w, completedOn: day(1) }, NO_LOGS, ['low_bmi'], day(2)),
    ).toMatchObject({ chosen: { kind: 'fiber_days' }, completedOn: day(1) });
  });
});

describe('the safety flags (AC13, AC14)', () => {
  it.each([
    ['pregnancy', ['plan_meals', 'log_days', 'checkin_days']],
    ['medical_condition', ['plan_meals', 'log_days', 'checkin_days']],
    ['low_bmi', ['protein_days', 'plan_meals', 'checkin_days']],
    ['low_target_bmi', ['protein_days', 'plan_meals', 'checkin_days']],
    ['calorie_floor', ChallengeKindSchema.options],
    ['ed_soft_stop', []],
    ['teen_limited', []],
  ] as const)('%s leaves %j', (flag, left) => {
    expect(ChallengeKindSchema.options.filter((k) => challengeAllowed(k, [flag]))).toEqual(left);
  });

  it.each(['injury', 'high_training_load'] as const)('%s takes only the training one', (flag) => {
    expect(ChallengeKindSchema.options.filter((k) => !challengeAllowed(k, [flag]))).toEqual([
      'plan_done',
    ]);
  });

  const profile = {
    safetyFlags: [] as SafetyFlag[],
    birthDate: '1990-05-01',
    onboardingCompletedAt: '2026-01-01T10:00:00.000Z',
  };
  it('hides everything with an eating-disorder signal or for a minor, before the switch', () => {
    const status = (over: Partial<typeof profile>, enabled = true) =>
      challengesStatus({ ...profile, ...over }, enabled, WEEK);
    expect(status({})).toBe('on');
    expect(status({}, false)).toBe('off');
    expect(status({ safetyFlags: ['ed_soft_stop'] }, false)).toBe('hidden');
    expect(status({ safetyFlags: ['teen_limited'] })).toBe('hidden');
    expect(status({ birthDate: '2010-01-01' })).toBe('hidden');
    expect(challengesStatus(null, true, WEEK)).toBe('hidden');
  });

  it('starts again on the Monday after the rule is lifted', () => {
    const paused = (createdAt: string, action: 'raised' | 'lifted' = 'lifted') =>
      challengesPaused({
        weekStart: WEEK,
        birthDate: profile.birthDate,
        safetyEvents: [{ action, createdAt }],
      });
    expect(paused('2026-12-22T10:00:00.000Z')).toBe(true);
    expect(paused('2026-12-20T10:00:00.000Z')).toBe(false);
    expect(paused('2026-12-22T10:00:00.000Z', 'raised')).toBe(false);
    // 18 on the Wednesday
    const turned = { weekStart: WEEK, birthDate: '2008-12-23', safetyEvents: [] };
    expect(challengesPaused(turned)).toBe(true);
    expect(challengesPaused({ ...turned, weekStart: day(7) })).toBe(false);
  });
});
