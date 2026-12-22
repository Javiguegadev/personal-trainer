import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { memoryPatterns, type MemoryPatternInput } from './patterns';

// A Tuesday, in winter time (UTC+1 in Madrid).
const TODAY = '2026-12-22';
const daysAgo = (n: number) => addDays(TODAY, -n);

const input = (over: Partial<MemoryPatternInput> = {}): MemoryPatternInput => ({
  today: TODAY,
  timeZone: 'Europe/Madrid',
  flags: [],
  mealItems: [],
  workouts: [],
  activities: [],
  decided: new Set(),
  ...over,
});

const breakfasts = (days: number, label = 'Avena', foodId: string | null = 'oats', from = 0) =>
  Array.from({ length: days }, (_, i) => ({
    foodId,
    label,
    localDate: daysAgo(from + i),
    mealType: 'breakfast' as const,
  }));

const session = (n: number, utcTime = '18:00', inputMethod: 'live' | 'manual' = 'live') => ({
  kind: 'gym' as const,
  inputMethod,
  startedAt: `${daysAgo(n)}T${utcTime}:00.000Z`,
  localDate: daysAgo(n),
});

describe('usual food (spec 032 AC5)', () => {
  it('needs the same food in the same meal on 8 days', () => {
    expect(memoryPatterns(input({ mealItems: breakfasts(7) }))).toEqual([]);
    expect(memoryPatterns(input({ mealItems: breakfasts(8) }))).toEqual([
      {
        kind: 'usual_food',
        key: 'usual_food:breakfast:oats',
        mealType: 'breakfast',
        foodName: 'Avena',
      },
    ]);
  });

  it('counts days, not items, and only the last 28 days', () => {
    const twice = [...breakfasts(5), ...breakfasts(5)];
    expect(memoryPatterns(input({ mealItems: twice }))).toEqual([]);
    expect(memoryPatterns(input({ mealItems: breakfasts(10, 'Avena', 'oats', 21) }))).toEqual([]);
  });

  it('proposes one food per meal, the most frequent, and the next once it is decided', () => {
    const mealItems = [...breakfasts(12), ...breakfasts(9, 'Plátano', 'banana')];
    const keys = (decided: string[]) =>
      memoryPatterns(input({ mealItems, decided: new Set(decided) })).map((p) => p.key);
    expect(keys([])).toEqual(['usual_food:breakfast:oats']);
    expect(keys(['usual_food:breakfast:oats'])).toEqual(['usual_food:breakfast:banana']);
  });

  it('never names an allergy, alcohol or a quick add', () => {
    for (const [label, id] of [
      ['Pan sin gluten', 'a'],
      ['Leche sin lactosa', 'b'],
      ['Cerveza', 'c'],
      ['Algo rápido', null],
    ] as const) {
      expect(memoryPatterns(input({ mealItems: breakfasts(12, label, id) })), label).toEqual([]);
    }
  });

  it('is not computed with ed_soft_stop (AC17)', () => {
    expect(memoryPatterns(input({ mealItems: breakfasts(12), flags: ['ed_soft_stop'] }))).toEqual(
      [],
    );
  });
});

describe('training time (AC5)', () => {
  const evening = [1, 3, 5, 8, 10].map((n) => session(n, '19:30'));

  it('needs 6 live sessions, read in the time zone of the user', () => {
    expect(memoryPatterns(input({ workouts: evening }))).toEqual([]);
    const six = [...evening, session(12, '19:30')];
    // 19:30 UTC is 20:30 in Madrid and 14:30 in New York.
    expect(memoryPatterns(input({ workouts: six }))).toEqual([
      { kind: 'training_time', key: 'training_time:evening', part: 'evening' },
    ]);
    expect(
      memoryPatterns(input({ workouts: six, timeZone: 'America/New_York' })).map((p) => p.key),
    ).toEqual(['training_time:afternoon']);
  });

  it('needs three of every four in the same part of the day', () => {
    const mixed = [...evening, session(12, '08:00'), session(15, '08:00')];
    expect(memoryPatterns(input({ workouts: mixed }))).toEqual([]);
    expect(
      memoryPatterns(input({ workouts: [...evening, session(12, '19:30'), session(15, '08:00')] })),
    ).toHaveLength(1);
  });

  it('ignores the sessions logged afterwards', () => {
    const workouts = [...evening, session(12, '19:30', 'manual')];
    expect(memoryPatterns(input({ workouts }))).toEqual([]);
  });
});

describe('training days (AC5): a pointer to "Mi semana"', () => {
  const undated = [{ kind: 'strength' as const, days: [] }];
  // Three Mondays, two Thursdays.
  const workouts = [1, 8, 15, 5, 12].map((n) => session(n, '08:00', 'manual'));

  it('needs the same weekday in 3 of 4 weeks', () => {
    expect(memoryPatterns(input({ workouts, activities: undated }))).toEqual([
      { kind: 'training_days', key: 'training_days:1', weekdays: [1] },
    ]);
  });

  it('says nothing when the week already has its gym days', () => {
    const activities = [
      {
        kind: 'strength' as const,
        days: [{ weekday: 1, startMinute: null, isMatch: false }],
      },
    ];
    expect(memoryPatterns(input({ workouts, activities }))).toEqual([]);
    expect(memoryPatterns(input({ workouts, activities: [] }))).toEqual([]);
  });
});

describe('memoryPatterns', () => {
  it('leaves out the decided ones and always gives the same list', () => {
    const full = input({
      mealItems: breakfasts(10),
      workouts: [1, 3, 5, 8, 10, 12].map((n) => session(n)),
    });
    expect(memoryPatterns(full)).toEqual(memoryPatterns(full));
    expect(
      memoryPatterns({ ...full, decided: new Set(['training_time:afternoon']) }).map((p) => p.kind),
    ).toEqual(['usual_food']);
  });
});
