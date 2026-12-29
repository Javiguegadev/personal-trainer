import { describe, expect, it } from 'vitest';
import {
  HEALTH_SYNC,
  healthFullReadDue,
  healthMetricsFrom,
  healthReadRange,
  healthRereadRange,
  healthSyncDue,
  healthSummaryCounts,
  syncAgo,
} from './sync';

const NOW = new Date('2026-12-16T08:00:00.000Z');
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000).toISOString();

describe('healthSyncDue (spec 027 AC4)', () => {
  it('syncs on the foreground at most once every 15 min', () => {
    expect(HEALTH_SYNC.foregroundMinutes).toBe(15);
    expect(healthSyncDue({ reason: 'foreground', lastSyncAt: null, now: NOW })).toBe(true);
    expect(healthSyncDue({ reason: 'foreground', lastSyncAt: minutesAgo(14), now: NOW })).toBe(
      false,
    );
    expect(healthSyncDue({ reason: 'foreground', lastSyncAt: minutesAgo(15), now: NOW })).toBe(
      true,
    );
  });

  it('always syncs on pull-to-refresh and right after connecting', () => {
    for (const reason of ['refresh', 'connect'] as const) {
      expect(healthSyncDue({ reason, lastSyncAt: minutesAgo(1), now: NOW })).toBe(true);
    }
  });

  it('syncs again when the clock went back (a last sync in the future)', () => {
    const future = new Date(NOW.getTime() + 60 * 60_000).toISOString();
    expect(healthSyncDue({ reason: 'foreground', lastSyncAt: future, now: NOW })).toBe(true);
  });
});

describe('healthFullReadDue (spec 027 D33)', () => {
  it('reads everything when asked, the first time and once a day', () => {
    const due = (reason: 'full' | 'refresh' | 'foreground', lastFullAt: string | null) =>
      healthFullReadDue({ reason, lastFullAt, now: NOW });
    expect(due('full', minutesAgo(1))).toBe(true);
    expect(due('foreground', null)).toBe(true);
    expect(due('refresh', minutesAgo(23 * 60))).toBe(false);
    expect(due('foreground', minutesAgo(24 * 60))).toBe(true);
    expect(due('foreground', minutesAgo(-60))).toBe(true);
  });
});

describe('healthReadRange (spec 027 D7)', () => {
  it('reads one day more than the 28-day window, so the first night is whole', () => {
    expect(healthReadRange({ now: NOW, today: '2026-12-16' })).toEqual({
      from: '2026-11-17T08:00:00.000Z',
      firstDay: '2026-11-19',
    });
  });
});

describe('healthSummaryCounts (spec 027 AC5)', () => {
  it('counts what a sync brought', () => {
    const response = {
      sleep: { written: ['2026-12-15', '2026-12-16'], skipped: ['2026-12-14'] },
      weights: { written: ['2026-12-16'], skipped: [], held: [] },
      workouts: { written: ['a', 'b', 'c'], skipped: ['d'], deleted: ['e'] },
      metrics: { days: [], workouts: [] },
      weightsIgnored: false,
      targetsChange: null,
    };
    expect(healthSummaryCounts(response)).toEqual({ nights: 2, weights: 1, workouts: 3 });
  });
});

describe('healthRereadRange (spec 027 review: whole days after a delta)', () => {
  const clock = { dayStartMinute: 0, timeZone: 'Europe/Madrid' };

  it('reads nothing again when nothing changed', () => {
    expect(healthRereadRange({ touched: [], now: NOW, today: '2026-12-16', clock })).toBeNull();
    expect(
      healthRereadRange({ touched: ['not a date'], now: NOW, today: '2026-12-16', clock }),
    ).toBeNull();
  });

  it('reads again from two days before the earliest change and sends from its local day', () => {
    // 06:30 in Madrid on the 15th: the night of the 15th and its evening before are read whole.
    expect(
      healthRereadRange({
        touched: ['2026-12-16T07:00:00.000Z', '2026-12-15T05:30:00.000Z'],
        now: NOW,
        today: '2026-12-16',
        clock,
      }),
    ).toEqual({ from: '2026-12-13T05:30:00.000Z', firstDay: '2026-12-15' });
  });

  it('uses the day start of spec 010: a change at 02:00 belongs to the day before', () => {
    const late = { dayStartMinute: 4 * 60, timeZone: 'Europe/Madrid' };
    expect(
      healthRereadRange({
        touched: ['2026-12-16T01:00:00.000Z'],
        now: NOW,
        today: '2026-12-16',
        clock: late,
      })?.firstDay,
    ).toBe('2026-12-15');
  });

  it('never reads before the 28-day window, and a change dated later than today counts as today', () => {
    expect(
      healthRereadRange({
        touched: ['2026-09-01T08:00:00.000Z'],
        now: NOW,
        today: '2026-12-16',
        clock,
      }),
    ).toEqual(healthReadRange({ now: NOW, today: '2026-12-16' }));
    expect(
      healthRereadRange({
        touched: ['2026-12-20T08:00:00.000Z'],
        now: NOW,
        today: '2026-12-16',
        clock,
      })?.firstDay,
    ).toBe('2026-12-16');
  });
});

describe('syncAgo (spec 027 AC5: "Hace 5 min")', () => {
  it('says just now under a minute, and for a last sync in the future', () => {
    expect(syncAgo({ at: minutesAgo(0.5), now: NOW })).toEqual({ unit: 'now' });
    expect(syncAgo({ at: minutesAgo(-10), now: NOW })).toEqual({ unit: 'now' });
  });

  it('counts whole minutes, hours and days', () => {
    expect(syncAgo({ at: minutesAgo(5), now: NOW })).toEqual({ unit: 'minutes', value: 5 });
    expect(syncAgo({ at: minutesAgo(59.9), now: NOW })).toEqual({ unit: 'minutes', value: 59 });
    expect(syncAgo({ at: minutesAgo(60), now: NOW })).toEqual({ unit: 'hours', value: 1 });
    expect(syncAgo({ at: minutesAgo(23 * 60 + 59), now: NOW })).toEqual({
      unit: 'hours',
      value: 23,
    });
    expect(syncAgo({ at: minutesAgo(3 * 24 * 60), now: NOW })).toEqual({ unit: 'days', value: 3 });
  });
});

describe('healthMetricsFrom (spec 040)', () => {
  const now = new Date('2026-12-29T08:00:00.000Z');
  const from = '2026-11-30T08:00:00.000Z';
  const base = { reason: 'foreground' as const, full: true, firstFull: false, from, now };

  it('looks at 3 days in the daily read, and at everything read otherwise', () => {
    expect(healthMetricsFrom(base)).toBe('2026-12-26T08:00:00.000Z');
    expect(healthMetricsFrom({ ...base, firstFull: true })).toBe(from);
    expect(healthMetricsFrom({ ...base, reason: 'full' })).toBe(from);
    expect(healthMetricsFrom({ ...base, reason: 'connect' })).toBe(from);
    expect(healthMetricsFrom({ ...base, full: false })).toBe(from);
  });
});
