import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { effortQuestion, loadView, trainingLoad, workoutsWithoutEffort } from './load';

const TODAY = '2026-12-28';
const w = (daysAgo: number, minutes: number, sessionRpe: number | null) => ({
  id: `w${daysAgo}`,
  localDate: addDays(TODAY, -daysAgo),
  startedAt: `${addDays(TODAY, -daysAgo)}T10:00:00.000Z`,
  minutes,
  sessionRpe,
  exercises: [],
  importPlatform: 'apple_health' as const,
});
/** One hour at effort 5 in each of the 4 earlier weeks. */
const USUAL = [w(8, 60, 5), w(15, 60, 5), w(22, 60, 5), w(29, 60, 5)];

describe('trainingLoad (spec 039 AC13–AC15)', () => {
  it('adds minutes × effort of 7 days, today included, against the mean of the 4 weeks before', () => {
    const load = trainingLoad([w(0, 30, 6), w(6, 30, 4), ...USUAL], TODAY);
    expect(load).toMatchObject({ basis: 'effort', week: 300, weekMinutes: 60, usual: 300 });
    expect(load.state).toBe('usual');
    expect(load.days).toHaveLength(7);
    expect(load.days[0]).toEqual({ date: '2026-12-22', value: 120, minutes: 30 });
    expect(load.days[6]).toEqual({ date: TODAY, value: 180, minutes: 30 });
  });

  it('puts the edges of the ratio inside the usual', () => {
    const state = (minutes: number) => trainingLoad([w(1, minutes, 5), ...USUAL], TODAY).state;
    expect(state(47)).toBe('below');
    expect(state(48)).toBe('usual');
    expect(state(78)).toBe('usual');
    expect(state(79)).toBe('above');
  });

  it('leaves a week off out of the usual week, and reads an empty current week as below', () => {
    const load = trainingLoad(USUAL.slice(0, 3), TODAY);
    expect(load).toMatchObject({ week: 0, usual: 300, state: 'below' });
    expect(trainingLoad([w(1, 60, 5), ...USUAL.slice(0, 3)], TODAY).state).toBe('usual');
  });

  it('has no usual week with workouts in fewer than 3 of the 4', () => {
    const load = trainingLoad([w(1, 60, 5), w(8, 60, 5), w(9, 60, 5), w(15, 60, 5)], TODAY);
    expect(load).toMatchObject({ usual: null, state: null, hasWorkouts: true });
  });

  it('compares both periods by minutes when either lacks efforts (AC14)', () => {
    const load = trainingLoad(
      [w(1, 90, 9), ...USUAL.map((x) => ({ ...x, sessionRpe: null }))],
      TODAY,
    );
    expect(load).toMatchObject({ basis: 'minutes', week: 90, usual: 60, state: 'above' });
  });

  it('counts a few missing efforts at the mean effort of their period', () => {
    const load = trainingLoad([w(1, 80, 5), w(2, 20, null), ...USUAL], TODAY);
    expect(load).toMatchObject({ basis: 'effort', week: 500, weekMissing: 1 });
  });

  it('ignores workouts outside the 35 days or in the future', () => {
    expect(trainingLoad([w(35, 60, 5), w(-1, 60, 5)], TODAY)).toMatchObject({
      week: 0,
      hasWorkouts: false,
      state: null,
    });
  });

  it('adds up two workouts of one day', () => {
    expect(trainingLoad([w(0, 30, 5), w(0, 20, 5)], TODAY).days[6]).toMatchObject({
      value: 250,
      minutes: 50,
    });
  });
});

describe('the effort question (AC17)', () => {
  it('asks about the newest imported workout of the last 3 days', () => {
    const list = [w(2, 30, null), w(1, 30, null), w(0, 30, 5)];
    expect(effortQuestion(list, TODAY, [], [])?.id).toBe('w1');
    expect(effortQuestion(list, TODAY, ['w1'], [])?.id).toBe('w2');
    expect(effortQuestion([w(3, 30, null)], TODAY, [], [])).toBeNull();
    expect(effortQuestion([{ ...w(1, 30, null), importPlatform: null }], TODAY, [], [])).toBeNull();
    expect(effortQuestion(list, TODAY, [], ['ed_soft_stop'])).toBeNull();
    expect(effortQuestion(list, TODAY, [], ['pregnancy'])).toBeNull();
  });

  it('lists every workout of the window without an effort that can be written again', () => {
    const lost = { ...w(4, 30, null), exercises: [{ exerciseId: null }] as never };
    const list = [w(34, 30, null), w(35, 30, null), w(3, 30, null), lost];
    expect(workoutsWithoutEffort(list, TODAY).map((x) => x.id)).toEqual(['w3', 'w34']);
  });
});

it('hides the load with an eating-disorder signal and the comparison in pregnancy', () => {
  expect(loadView(['ed_soft_stop', 'pregnancy'])).toBe('hidden');
  expect(loadView(['pregnancy'])).toBe('minutes');
  expect(loadView(['injury'])).toBe('full');
});
