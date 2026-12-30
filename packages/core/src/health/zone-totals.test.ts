import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { zoneTotals } from './zone-totals';

const TODAY = '2026-12-29';
const w = (id: string, daysAgo: number) => ({ id, localDate: addDays(TODAY, -daysAgo) });
const m = (workoutId: string, seconds: number[] | null) => ({
  workoutId,
  zones: seconds && { seconds, estimatedMaxHr: 184 },
});

describe('zoneTotals (spec 042 AC8, AC16, AC17)', () => {
  const log = [w('a', 0), w('b', 29), w('old', 30), w('none', 3)];
  const metrics = [
    m('a', [60, 120, 0, 30, 0]),
    m('b', [0, 60, 600, 0, 0]),
    m('old', [900, 0, 0, 0, 0]),
    m('none', null),
    m('deleted', [900, 0, 0, 0, 0]),
  ];

  it('adds up the zones of the log of the last 30 days', () => {
    expect(zoneTotals(log, metrics, TODAY, [])).toEqual({
      seconds: [60, 180, 600, 30, 0],
      workouts: 2,
    });
  });

  it('is null without any time in a zone', () => {
    expect(zoneTotals(log, [], TODAY, [])).toBeNull();
    expect(zoneTotals(log, [m('a', [0, 0, 0, 0, 0])], TODAY, [])).toBeNull();
  });

  it('is hidden with ed_soft_stop, in pregnancy and for a minor', () => {
    expect(zoneTotals(log, metrics, TODAY, ['ed_soft_stop'])).toBeNull();
    expect(zoneTotals(log, metrics, TODAY, ['pregnancy'])).toBeNull();
    expect(zoneTotals(log, metrics, TODAY, ['teen_limited'])).toBeNull();
  });
});
