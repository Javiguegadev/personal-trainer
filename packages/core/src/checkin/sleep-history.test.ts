import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { sleepHistory } from './sleep-history';

const TODAY = '2026-12-27';
const night = (
  daysAgo: number,
  sleepMinutes: number | null,
  source = 'health_import' as const,
) => ({
  localDate: addDays(TODAY, -daysAgo),
  sleepMinutes,
  source,
  recordedAt: `${addDays(TODAY, -daysAgo)}T07:00:00.000Z`,
});

describe('sleepHistory (spec 027 D34)', () => {
  it('lists the nights of 28 days, newest first, without the days that have no sleep', () => {
    const { nights } = sleepHistory(
      [
        night(28, 400),
        night(27, 410),
        night(3, null),
        night(0, 438),
        { ...night(1, 450), source: 'manual' },
      ],
      TODAY,
    );
    expect(nights).toEqual([
      { localDate: '2026-12-27', minutes: 438, imported: true },
      { localDate: '2026-12-26', minutes: 450, imported: false },
      { localDate: '2026-11-30', minutes: 410, imported: true },
    ]);
  });

  it('gives the mean of the last 7 days from 3 nights', () => {
    const two = [night(0, 400), night(6, 500), night(7, 900)];
    expect(sleepHistory(two, TODAY).averageMinutes).toBeNull();
    expect(sleepHistory([...two, night(2, 480)], TODAY).averageMinutes).toBe(460);
  });
});
