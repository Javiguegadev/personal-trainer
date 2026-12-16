import { describe, expect, it } from 'vitest';
import { HEALTH_SYNC, healthReadRange, healthSyncDue, healthSummaryCounts } from './sync';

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
      weightsIgnored: false,
      targetsChange: null,
    };
    expect(healthSummaryCounts(response)).toEqual({ nights: 2, weights: 1, workouts: 3 });
  });
});
