import {
  INSIGHT_AREAS,
  InsightPatternSchema,
  type InsightKind,
  type InsightPattern,
  type SafetyFlag,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { addDays, isoWeekday } from '../dates';
import {
  chooseInsights,
  insightsFrom,
  weeklyInsights,
  type FoundInsight,
  type WeeklyInsightsInput,
} from './insights';

const WEEK = '2026-12-14';
const FROM = insightsFrom(WEEK);
/** The 56 days of the long window, oldest first. */
const DAYS = Array.from({ length: 56 }, (_, i) => addDays(FROM, i));
/** 0: the reviewed week; 7: the first of the window. */
const weeksAgo = (day: string) => Math.floor((55 - DAYS.indexOf(day)) / 7);

type Checkin = WeeklyInsightsInput['checkins'][number];
type LoggedWorkout = WeeklyInsightsInput['workouts'][number];
type Item = WeeklyInsightsInput['mealItems'][number];

const night = (
  localDate: string,
  sleepMinutes: number | null,
  stress: Checkin['stress'] = null,
  source: 'manual' | 'health_import' = 'manual',
): Checkin => ({
  localDate,
  sleepMinutes,
  stress,
  source,
  recordedAt: `${localDate}T08:00:00.000Z`,
});
const session = (localDate: string, over: Partial<LoggedWorkout> = {}): LoggedWorkout => ({
  localDate,
  minutes: 60,
  sessionRpe: null,
  kind: 'gym',
  plannedWorkoutId: null,
  ...over,
});
/** A day logged in full: three meals with 2,100 kcal. */
const foodDay = (localDate: string, proteinG: number, fiberG: number | null = 30): Item[] =>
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

const input = (over: Partial<WeeklyInsightsInput> = {}): WeeklyInsightsInput => ({
  weekStart: WEEK,
  profile: { birthDate: '1990-05-01', safetyFlags: [], week: { workPattern: 'fixed' } },
  mealItems: [],
  workouts: [],
  checkins: [],
  plannedWorkouts: [],
  targets: { kcal: 2200, proteinG: 130, fiberG: 28 },
  managed: { nutrition: false, training: false },
  recentKinds: [],
  ...over,
});
const profile = (over: Partial<WeeklyInsightsInput['profile']>) => ({
  ...input().profile,
  ...over,
});
const run = (over: Partial<WeeklyInsightsInput>) => weeklyInsights(input(over))!;
const kinds = (over: Partial<WeeklyInsightsInput>) => run(over).patterns.map((p) => p.kind);
const find = (kind: InsightKind, over: Partial<WeeklyInsightsInput>) =>
  run(over).patterns.find((p) => p.kind === kind);

/** Nights of `now` minutes in the reviewed week and `before` in the others. */
const nights = (now: number, before: number) =>
  DAYS.map((d) => night(d, weeksAgo(d) === 0 ? now : before));

describe('sleep patterns (spec 035 AC2)', () => {
  it('tells a change of half an hour against the weeks before, either way', () => {
    expect(find('sleep_change', { checkins: nights(450, 480) })).toMatchObject({
      averageMinutes: 450,
      beforeMinutes: 480,
      // The week still has 7 hours or more: the source would make a problem of it
      passages: [],
    });
    expect(find('sleep_change', { checkins: nights(410, 480) })).toMatchObject({
      passages: ['g-sleep-01'],
    });
    expect(find('sleep_change', { checkins: nights(510, 480) })).toBeDefined();
    expect(kinds({ checkins: nights(451, 480) })).toEqual([]);
  });

  it('needs four nights in the week and two usable weeks before', () => {
    const few = nights(400, 480).filter(
      (c) => weeksAgo(c.localDate) > 0 || c.localDate < '2026-12-17',
    );
    expect(run({ checkins: few }).missing).toContain('sleep');
    const recent = nights(400, 480).filter((c) => weeksAgo(c.localDate) <= 1);
    expect(kinds({ checkins: recent })).toEqual([]);
  });

  it('never tells a new way of measuring as a change', () => {
    const checkins = DAYS.map((d) =>
      weeksAgo(d) === 0 ? night(d, 405, null, 'health_import') : night(d, 450),
    );
    expect(kinds({ checkins })).toEqual([]);
    const measured = checkins.map((c) => ({ ...c, source: 'health_import' as const }));
    expect(kinds({ checkins: measured })).toEqual(['sleep_change']);
  });

  it('tells several short weeks, only at the ages of its passage', () => {
    expect(find('sleep_short', { checkins: nights(400, 410) })).toMatchObject({
      averageMinutes: 400,
      weeks: 5,
      ofWeeks: 5,
    });
    expect(kinds({ checkins: nights(420, 410) })).toEqual([]);
    for (const birthDate of ['2009-12-30', '1960-01-01']) {
      expect(kinds({ checkins: nights(400, 410), profile: profile({ birthDate }) })).toEqual([]);
    }
  });

  it('tells harder sessions after short nights, with four on each side', () => {
    const checkins = DAYS.map((d, i) => night(d, i % 2 === 0 ? 350 : 520));
    const trained = DAYS.slice(0, 8);
    const workouts = (short: number) =>
      trained.map((d, i) => session(d, { sessionRpe: i % 2 === 0 ? short : 7 }));
    expect(find('sleep_effort', { checkins, workouts: workouts(8) })).toMatchObject({
      rpeShort: 8,
      rpeRest: 7,
      sessionsShort: 4,
      sessionsRest: 4,
      passages: [],
    });
    expect(kinds({ checkins, workouts: workouts(7) })).not.toContain('sleep_effort');
    expect(kinds({ checkins, workouts: workouts(9).slice(1) })).not.toContain('sleep_effort');
  });
});

describe('stress patterns (AC2)', () => {
  it('tells shorter nights on high-stress days', () => {
    const checkins = (less: number) =>
      DAYS.map((d, i) => (i % 5 === 0 ? night(d, 480 - less, 'high') : night(d, 480, 'normal')));
    expect(find('stress_sleep', { checkins: checkins(30) })).toMatchObject({
      highMinutes: 450,
      restMinutes: 480,
      highDays: 12,
      restDays: 44,
    });
    expect(kinds({ checkins: checkins(29) })).toEqual([]);
    expect(kinds({ checkins: checkins(60).slice(-20) })).not.toContain('stress_sleep');
  });

  it('tells the weekday with the most stress, but not to shift workers', () => {
    const checkins = DAYS.map((d) => night(d, null, isoWeekday(d) === 1 ? 'high' : 'low'));
    expect(find('stress_weekday', { checkins })).toMatchObject({
      weekday: 1,
      highDays: 8,
      answeredDays: 8,
    });
    for (const workPattern of ['shifts', 'irregular'] as const) {
      expect(kinds({ checkins, profile: profile({ week: { workPattern } }) })).toEqual([]);
    }
    const everyDay = DAYS.map((d) => night(d, null, 'high'));
    expect(kinds({ checkins: everyDay })).toEqual([]);
  });
});

describe('training patterns (AC2)', () => {
  const planned = DAYS.filter((d) => [2, 4].includes(isoWeekday(d))).map((localDate) => ({
    id: localDate,
    localDate,
    kind: 'gym' as const,
  }));
  /** Every Tuesday done, and the Thursdays of the first `n` weeks, on the day after. */
  const doneThursdays = (n: number) =>
    planned
      .filter((p) => isoWeekday(p.localDate) === 2 || weeksAgo(p.localDate) >= 8 - n)
      .map((p) => session(addDays(p.localDate, 1), { plannedWorkoutId: p.id }));

  it('tells the weekday whose sessions move', () => {
    const over = { plannedWorkouts: planned, workouts: doneThursdays(4) };
    expect(find('plan_weekday', over)).toEqual({
      kind: 'plan_weekday',
      weekday: 4,
      planned: 8,
      done: 4,
      restPlanned: 8,
      restDone: 8,
      passages: [],
      limits: [],
    });
    expect(kinds({ ...over, workouts: doneThursdays(5) })).not.toContain('plan_weekday');
    expect(kinds({ ...over, profile: profile({ week: { workPattern: 'shifts' } }) })).not.toContain(
      'plan_weekday',
    );
  });

  it('counts a session logged apart from the plan, the same kind on its day, once', () => {
    const loose = planned.map((p) => session(p.localDate));
    expect(kinds({ plannedWorkouts: planned, workouts: loose })).not.toContain('plan_weekday');
    const padel = planned.map((p) =>
      session(p.localDate, { kind: isoWeekday(p.localDate) === 2 ? 'gym' : 'sport' }),
    );
    const over = { plannedWorkouts: planned, workouts: padel };
    expect(find('plan_weekday', over)).toMatchObject({ weekday: 4, done: 0, restDone: 8 });
    const twice = planned.flatMap((p) =>
      isoWeekday(p.localDate) === 4 ? [p, { ...p, id: `${p.id}-2` }] : [p],
    );
    expect(find('plan_weekday', { plannedWorkouts: twice, workouts: loose })).toMatchObject({
      planned: 16,
      done: 8,
    });
  });

  const weekly = (now: number, before: number, weeks = 8) =>
    DAYS.filter((d) => isoWeekday(d) === 3 && weeksAgo(d) < weeks).map((d) =>
      session(d, { minutes: weeksAgo(d) === 0 ? now : before }),
    );

  it('tells a change of 30 % and an hour in the minutes trained, up or down', () => {
    expect(find('training_change', { workouts: weekly(260, 200) })).toMatchObject({
      trainedMinutes: 260,
      beforeMinutes: 200,
    });
    expect(find('training_change', { workouts: weekly(140, 200) })).toBeDefined();
    expect(kinds({ workouts: weekly(259, 200) })).toEqual([]);
    expect(kinds({ workouts: weekly(130, 100) })).toEqual([]);
  });

  it('never tells a week without training, nor one after a short history', () => {
    expect(kinds({ workouts: weekly(0, 200).filter((w) => w.minutes > 0) })).toEqual([]);
    expect(kinds({ workouts: weekly(400, 200, 3) })).toEqual([]);
  });

  it('leaves the first week of the log out, which may be half a one', () => {
    const workouts = (now: number) =>
      weekly(now, 200, 5).map((w) => (weeksAgo(w.localDate) === 4 ? { ...w, minutes: 40 } : w));
    expect(kinds({ workouts: workouts(220) })).toEqual([]);
    expect(find('training_change', { workouts: workouts(300) })).toMatchObject({
      beforeMinutes: 200,
    });
  });

  it('tells the first time the aerobic average reaches the WHO range', () => {
    const cardio = (recent: number, kind: 'cardio' | 'gym' = 'cardio') =>
      DAYS.filter((d) => isoWeekday(d) === 3).map((d) =>
        // The last week rounds the average up; the change is under an hour
        session(d, { kind, minutes: weeksAgo(d) === 0 ? recent : 145 }),
      );
    expect(find('activity_level', { workouts: cardio(165) })).toMatchObject({
      averageMinutes: 150,
      passages: ['g-activity-01'],
    });
    expect(kinds({ workouts: cardio(160) })).toEqual([]);
    expect(kinds({ workouts: cardio(165, 'gym') })).toEqual([]);
    expect(
      kinds({ workouts: DAYS.map((d) => session(d, { kind: 'sport', minutes: 30 })) }),
    ).toEqual([]);
    // Four weeks imported at once are not the first time
    const imported = cardio(300).filter((w) => weeksAgo(w.localDate) < 4);
    expect(kinds({ workouts: imported })).not.toContain('activity_level');
    for (const flag of [
      'injury',
      'high_training_load',
      'low_bmi',
      'medical_condition',
    ] as SafetyFlag[]) {
      expect(kinds({ workouts: cardio(165), profile: profile({ safetyFlags: [flag] }) })).toEqual(
        [],
      );
    }
  });

  it('measures a minor with 60 minutes a day (AC13)', () => {
    const workouts = (minutes: number) =>
      DAYS.map((d) => session(d, { kind: 'sport', minutes: weeksAgo(d) === 0 ? minutes : 58 }));
    const teen = profile({ birthDate: '2010-01-10', safetyFlags: ['teen_limited'] });
    expect(find('activity_level', { workouts: workouts(66), profile: teen })).toMatchObject({
      averageMinutes: 420,
      passages: ['g-activity-05'],
    });
    expect(kinds({ workouts: workouts(63), profile: teen })).toEqual([]);
  });
});

describe('food patterns (AC2)', () => {
  const days = (proteinG: number, fiberG: number | null = 30) =>
    DAYS.flatMap((d) => foodDay(d, proteinG, fiberG));

  it('tells protein 15 % under the target over several weeks', () => {
    expect(find('protein_gap', { mealItems: days(110) })).toMatchObject({
      averageG: 110,
      targetG: 130,
      weeks: 5,
      passages: [],
      limits: [],
    });
    expect(kinds({ mealItems: days(111) })).toEqual([]);
  });

  it('counts only days logged in full', () => {
    const oneMeal = days(60).filter((i) => i.mealType === 'breakfast');
    expect(run({ mealItems: oneMeal })).toMatchObject({ patterns: [] });
    expect(run({ mealItems: oneMeal }).missing).toContain('food');
  });

  it('never tells a forgotten dinner as a gap', () => {
    // Two of the three meals: 1,400 of 2,200 kcal
    const noDinner = days(150, 30).filter((i) => i.mealType !== 'dinner');
    expect(run({ mealItems: noDinner })).toMatchObject({ patterns: [] });
    expect(run({ mealItems: noDinner }).missing).toContain('food');
    const weekends = DAYS.flatMap((d) =>
      foodDay(d, 150).filter((i) => isoWeekday(d) < 6 || i.mealType !== 'dinner'),
    );
    expect(kinds({ mealItems: weekends })).toEqual([]);
  });

  it('never tells fibre that is adequate, unknown or for somebody with a low weight', () => {
    const targets = { kcal: 2200, proteinG: 130, fiberG: 42 };
    expect(kinds({ mealItems: days(130, 25), targets })).toEqual([]);
    expect(kinds({ mealItems: days(130, 24), targets })).toEqual(['fiber_gap']);
    const teen = profile({ birthDate: '2010-01-10' });
    expect(kinds({ mealItems: days(130, 21), profile: teen })).toEqual([]);
    expect(find('fiber_gap', { mealItems: days(130, 20), profile: teen })?.passages).toEqual([]);
    const low = profile({ safetyFlags: ['low_bmi'] });
    expect(kinds({ mealItems: days(130, 15), profile: low })).toEqual([]);
    const oneUnknown = days(130, 21).map((i) =>
      i.mealType === 'dinner' ? { ...i, nutrients: { ...i.nutrients, fiberG: null } } : i,
    );
    expect(kinds({ mealItems: oneUnknown })).toEqual([]);
  });

  it('tells fibre 25 % under the target, when the foods have a value', () => {
    expect(find('fiber_gap', { mealItems: days(130, 21) })).toMatchObject({
      averageG: 21,
      targetG: 28,
    });
    expect(kinds({ mealItems: days(130, 22) })).toEqual([]);
    expect(kinds({ mealItems: days(130, null) })).toEqual([]);
  });

  it('tells weekends with less protein', () => {
    const mealItems = (weekend: number) =>
      DAYS.flatMap((d) => foodDay(d, isoWeekday(d) >= 6 ? weekend : 150));
    expect(find('protein_weekend', { mealItems: mealItems(120) })).toMatchObject({
      weekendG: 120,
      otherG: 150,
    });
    expect(kinds({ mealItems: mealItems(121) })).toEqual([]);
    expect(kinds({ mealItems: mealItems(120), targets: null })).toEqual([]);
    const shifts = profile({ week: { workPattern: 'shifts' } });
    expect(kinds({ mealItems: mealItems(120), profile: shifts })).toEqual([]);
  });

  it('compares with the targets in use and needs them for the gaps', () => {
    expect(kinds({ mealItems: days(110), targets: null })).toEqual([]);
  });
});

describe('the profile (AC12 to AC14)', () => {
  const mealItems = DAYS.flatMap((d) => foodDay(d, 90));

  it('gives nothing with an eating-disorder signal or a pregnancy', () => {
    for (const flag of ['ed_soft_stop', 'pregnancy'] as SafetyFlag[]) {
      expect(
        weeklyInsights(input({ mealItems, profile: profile({ safetyFlags: [flag] }) })),
      ).toBeNull();
    }
  });

  it('takes the idea away where a doctor or a professional decides', () => {
    const limits = (over: Partial<WeeklyInsightsInput>) =>
      find('protein_gap', { mealItems, ...over })?.limits;
    expect(limits({ profile: profile({ safetyFlags: ['medical_condition'] }) })).toEqual([
      'no_idea',
      'ask_doctor',
    ]);
    expect(limits({ managed: { nutrition: true, training: false } })).toEqual(['no_idea']);
    expect(limits({ managed: { nutrition: false, training: true } })).toEqual([]);
  });

  it('only states a training change with an injury or a medical condition', () => {
    const workouts = DAYS.filter((d) => isoWeekday(d) === 3).map((d) =>
      session(d, { minutes: weeksAgo(d) === 0 ? 300 : 100 }),
    );
    for (const flag of ['injury', 'medical_condition'] as SafetyFlag[]) {
      const over = { workouts, profile: profile({ safetyFlags: [flag] }) };
      expect(find('training_change', over)?.limits).toEqual(['no_idea']);
    }
  });
});

describe('the choice (AC3, AC4)', () => {
  const at = (kind: InsightKind, strength: number): FoundInsight => ({
    pattern: { kind } as InsightPattern,
    strength,
  });
  const chosen = (found: FoundInsight[], recent: InsightKind[] = []) =>
    chooseInsights(found, recent).map((p) => p.kind);

  it('keeps one per area, three in all, the furthest first', () => {
    expect(
      chosen([
        at('sleep_change', 1.2),
        at('sleep_effort', 2),
        at('stress_sleep', 1.5),
        at('training_change', 3),
        at('protein_gap', 1.1),
      ]),
    ).toEqual(['training_change', 'sleep_effort', 'stress_sleep']);
    expect(chosen([at('fiber_gap', 1), at('protein_gap', 1)])).toEqual(['protein_gap']);
  });

  it('makes a recent one wait, unless nothing else stands out', () => {
    const found = [at('sleep_change', 2), at('protein_gap', 1)];
    expect(chosen(found, ['sleep_change'])).toEqual(['protein_gap']);
    expect(chosen(found, ['sleep_change', 'protein_gap'])).toEqual(['sleep_change', 'protein_gap']);
  });

  it('says which areas have too little, and never asks for training from who logs none', () => {
    expect(run({})).toEqual({
      weekStart: WEEK,
      patterns: [],
      missing: ['sleep', 'stress', 'food'],
      rulesVersion: 'insights-v1',
    });
    expect(run({ workouts: [session(WEEK)] }).missing).toContain('training');
  });

  it('gives valid patterns, the same for the same logs in any order, and ignores later days', () => {
    const full: Partial<WeeklyInsightsInput> = {
      checkins: DAYS.map((d) =>
        night(d, weeksAgo(d) === 0 ? 340 : 440, isoWeekday(d) === 1 ? 'high' : 'low'),
      ),
      workouts: DAYS.filter((d) => isoWeekday(d) % 2 === 0).map((d) =>
        session(d, { minutes: weeksAgo(d) === 0 ? 150 : 50 }),
      ),
      mealItems: DAYS.flatMap((d) => foodDay(d, 80, 10)),
    };
    const draft = run(full);
    expect(draft.patterns).toHaveLength(3);
    expect(new Set(draft.patterns.map((p) => INSIGHT_AREAS[p.kind])).size).toBe(3);
    for (const p of draft.patterns) expect(InsightPatternSchema.parse(p)).toEqual(p);
    const shuffled = {
      checkins: [...full.checkins!].reverse().concat(night(addDays(WEEK, 8), 900)),
      workouts: [...full.workouts!].reverse().concat(session(addDays(WEEK, 8), { minutes: 900 })),
      mealItems: [...full.mealItems!].reverse(),
    };
    expect(run(shuffled)).toEqual(draft);
  });
});
