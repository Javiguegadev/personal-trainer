import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { latestNight, sleepRegularity } from './regularity';

const TODAY = '2026-12-29';

/** Nights ending today and before, from "HH:mm" to "HH:mm" in UTC. */
const nights = (times: readonly [string, string][], firstAge = 0) =>
  times.map(([from, to], i) => {
    const localDate = addDays(TODAY, -firstAge - i);
    const start = from > '12:00' ? addDays(localDate, -1) : localDate;
    return {
      localDate,
      night: { startedAt: `${start}T${from}:00Z`, endedAt: `${localDate}T${to}:00Z`, phases: null },
    };
  });

const same = (count: number): [string, string][] =>
  Array.from({ length: count }, () => ['23:00', '07:00']);

describe('sleepRegularity (spec 041 AC8, AC9)', () => {
  it('compares times around midnight as a clock', () => {
    const days = nights([
      ['23:30', '07:00'],
      ['23:40', '07:10'],
      ['23:50', '07:20'],
      ['00:00', '07:30'],
      ['00:10', '07:40'],
      ['00:20', '07:50'],
      ['00:30', '08:00'],
    ]);
    expect(sleepRegularity(days, TODAY, 'fixed', 'UTC')).toEqual({
      kind: 'known',
      asleep: { minute: 0, marginMinutes: 30 },
      awake: { minute: 450, marginMinutes: 30 },
    });
  });

  it('a single odd night does not move it', () => {
    const days = nights([...same(7), ['04:00', '11:00']]);
    expect(sleepRegularity(days, TODAY, null, 'UTC')).toEqual({
      kind: 'known',
      asleep: { minute: 1380, marginMinutes: 5 },
      awake: { minute: 420, marginMinutes: 5 },
    });
  });

  it('tells the weekends: 8 of 10 nights fall within the margin', () => {
    const days = nights([...same(10), ...Array(4).fill(['02:00', '10:00'])]);
    expect(sleepRegularity(days, TODAY, 'fixed', 'UTC')).toEqual({
      kind: 'known',
      asleep: { minute: 1380, marginMinutes: 180 },
      awake: { minute: 420, marginMinutes: 180 },
    });
  });

  it('gives no usual time when the hours change by more than 3 h, as with fixed night shifts', () => {
    const days = nights([
      ...Array(4).fill(['08:30', '15:00']),
      ...Array(4).fill(['00:30', '08:00']),
    ]);
    expect(sleepRegularity(days, TODAY, 'fixed', 'UTC')).toEqual({ kind: 'varied' });
  });

  it('never says 24:00', () => {
    const days = nights(Array.from({ length: 7 }, () => ['23:59', '07:00'] as [string, string]));
    expect(sleepRegularity(days, TODAY, null, 'UTC')).toMatchObject({ asleep: { minute: 0 } });
  });

  it('says how many nights are missing; nights without times or older do not count', () => {
    expect(sleepRegularity(nights(same(5)), TODAY, 'none', 'UTC')).toEqual({
      kind: 'missing',
      nights: 2,
    });
    const without = { localDate: addDays(TODAY, -8), night: null };
    const days = [...nights(same(6)), without, ...nights(same(3), 14)];
    expect(sleepRegularity(days, TODAY, 'none', 'UTC')).toEqual({ kind: 'missing', nights: 1 });
  });

  it('says nothing of shift and irregular workers', () => {
    expect(sleepRegularity(nights(same(10)), TODAY, 'shifts', 'UTC')).toBeNull();
    expect(sleepRegularity(nights(same(10)), TODAY, 'irregular', 'UTC')).toBeNull();
  });

  it('uses the wall clock of the time zone', () => {
    expect(sleepRegularity(nights(same(7)), TODAY, null, 'Europe/Madrid')).toMatchObject({
      asleep: { minute: 0 },
      awake: { minute: 480 },
    });
  });
});

describe('latestNight (spec 041 AC5)', () => {
  const night = (age: number) => ({
    localDate: addDays(TODAY, -age),
    minutes: 420,
    imported: true,
  });

  it('is the newest of today and the two days before', () => {
    expect(latestNight([night(2), night(0), night(1)], TODAY)?.localDate).toBe(TODAY);
    expect(latestNight([night(2)], TODAY)?.localDate).toBe(addDays(TODAY, -2));
    expect(latestNight([night(3)], TODAY)).toBeNull();
    expect(latestNight([], TODAY)).toBeNull();
  });
});
