import type { HrvMethod } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { heartHistory, usualRange, usualState } from './usual-range';

const TODAY = '2026-12-29';

/** One value per day, the first one `firstAge` days before today and the rest before it. */
const points = (values: readonly number[], firstAge = 1) =>
  values.map((value, i) => ({ localDate: addDays(TODAY, -firstAge - i), value }));

const resting = (values: readonly number[], firstAge = 0) =>
  points(values, firstAge).map((p) => ({
    localDate: p.localDate,
    restingHr: p.value,
    hrv: null,
  }));

const variability = (values: readonly number[], method: HrvMethod, firstAge = 0) =>
  points(values, firstAge).map((p) => ({
    localDate: p.localDate,
    restingHr: null,
    hrv: { ms: p.value, method },
  }));

const fill = (count: number, value: number) => Array.from({ length: count }, () => value);

describe('usualRange (spec 041 AC12)', () => {
  it('goes from the 10th to the 90th percentile', () => {
    const values = Array.from({ length: 21 }, (_, i) => 50 + i);
    expect(usualRange(points(values), TODAY, 'restingHr')).toEqual({
      range: { low: 51, median: 60, high: 69 },
    });
  });

  it('holds about 8 of 10 days with only 14 of them', () => {
    const values = Array.from({ length: 14 }, (_, i) => 30 + 2 * i);
    expect(usualRange(points(values), TODAY, 'hrv')).toEqual({
      range: { low: 31, median: 43, high: 55 },
    });
  });

  it('says how many days are missing until there are 14', () => {
    expect(usualRange(points(fill(13, 60)), TODAY, 'restingHr')).toEqual({ missingDays: 1 });
    expect(usualRange([], TODAY, 'restingHr')).toEqual({ missingDays: 14 });
    expect(usualRange(points(fill(14, 60)), TODAY, 'restingHr')).toHaveProperty('range');
  });

  it('leaves out the day of the value and the days more than 28 before it', () => {
    const own = { localDate: TODAY, value: 150 };
    const old = { localDate: addDays(TODAY, -29), value: 150 };
    expect(usualRange([own, old, ...points(fill(13, 60))], TODAY, 'restingHr')).toEqual({
      missingDays: 1,
    });
    const edge = { localDate: addDays(TODAY, -28), value: 60 };
    expect(usualRange([edge, ...points(fill(13, 60))], TODAY, 'restingHr')).toHaveProperty('range');
  });

  it('is never narrower than 3 bpm, or 10 % of the median, to each side', () => {
    expect(usualRange(points(fill(14, 60)), TODAY, 'restingHr')).toEqual({
      range: { low: 57, median: 60, high: 63 },
    });
    expect(usualRange(points(fill(14, 45)), TODAY, 'hrv')).toEqual({
      range: { low: 40.5, median: 45, high: 49.5 },
    });
  });
});

describe('usualState (spec 041 AC13)', () => {
  it('counts the edges as inside', () => {
    const range = { low: 57, median: 60, high: 63 };
    expect([56, 57, 63, 64].map((v) => usualState(v, range))).toEqual([
      'below',
      'inside',
      'inside',
      'above',
    ]);
  });
});

describe('heartHistory (spec 041 AC11, AC15, AC18)', () => {
  it('is null without a value in the last 28 days', () => {
    expect(heartHistory([], 'restingHr', TODAY, [])).toBeNull();
    expect(heartHistory(resting([60], 28), 'restingHr', TODAY, [])).toBeNull();
    expect(heartHistory(resting([60], 27), 'restingHr', TODAY, [])).not.toBeNull();
    expect(heartHistory(resting([60]), 'hrv', TODAY, [])).toBeNull();
  });

  it('gives the latest value; it is recent for today and the two days before', () => {
    const at = (age: number) => heartHistory(resting([61, 60], age), 'restingHr', TODAY, [])!;
    expect(at(0).latest).toEqual({ localDate: TODAY, value: 61 });
    expect(at(2).recent).toBe(true);
    expect(at(3).recent).toBe(false);
  });

  it('compares the latest value with the days before it', () => {
    const history = heartHistory(resting([70, ...fill(14, 60)]), 'restingHr', TODAY, []);
    expect(history?.comparison).toEqual({
      kind: 'known',
      range: { low: 57, median: 60, high: 63 },
      state: 'above',
    });
    expect(heartHistory(resting([70, 60]), 'restingHr', TODAY, [])?.comparison).toEqual({
      kind: 'missing',
      days: 13,
    });
  });

  it('gives no comparison in a pregnancy', () => {
    const history = heartHistory(resting(fill(20, 60)), 'restingHr', TODAY, ['pregnancy']);
    expect(history?.comparison).toEqual({ kind: 'hidden' });
    expect(history?.latest.value).toBe(60);
  });

  it('gives 28 days oldest first, with null for a day without a value', () => {
    const history = heartHistory(resting([60, 62], 1), 'restingHr', TODAY, [])!;
    expect(history.series).toHaveLength(28);
    expect(history.series.slice(-3).map((p) => p.value)).toEqual([62, 60, null]);
    expect(history.series.at(-1)?.localDate).toBe(TODAY);
  });

  it('never mixes two methods of variability', () => {
    const days = [...variability([50], 'rmssd'), ...variability(fill(20, 90), 'sdnn', 1)];
    const history = heartHistory(days, 'hrv', TODAY, [])!;
    expect(history.method).toBe('rmssd');
    expect(history.comparison).toEqual({ kind: 'missing', days: 14 });
    expect(history.series.filter((p) => p.value !== null)).toHaveLength(1);
  });
});
