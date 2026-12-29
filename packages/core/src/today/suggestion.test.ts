import { describe, expect, it } from 'vitest';
import { todaySuggestion } from './suggestion';

type Input = Parameters<typeof todaySuggestion>[0];
const base: Input = {
  live: false,
  readiness: { level: 'normal', reasons: [] },
  plan: { session: { exercises: [{ sets: 3 }] }, activities: [] },
  trainingPending: true,
  loadState: 'usual',
  foodLogged: false,
  minuteOfDay: 16 * 60,
  flags: [],
  hidden: [],
};
const kind = (change: Partial<Input>) => todaySuggestion({ ...base, ...change })?.kind ?? null;

describe('todaySuggestion (spec 039 AC5, AC6)', () => {
  it('takes the first that applies', () => {
    const tired = { level: 'reduced', reasons: ['short_sleep'] } as const;
    const readiness: Input['readiness'] = { level: tired.level, reasons: [...tired.reasons] };
    expect(kind({ live: true, readiness })).toBe('session');
    expect(kind({ readiness, loadState: 'above' })).toBe('readiness');
    expect(kind({ loadState: 'above' })).toBe('load');
    expect(kind({})).toBe('training');
    expect(kind({ trainingPending: false, readiness, loadState: 'above' })).toBe('food');
  });

  it('says what the routine session loses', () => {
    const suggestion = todaySuggestion({
      ...base,
      readiness: { level: 'reduced', reasons: ['short_sleep'] },
    });
    expect(suggestion).toMatchObject({
      kind: 'readiness',
      line: { type: 'routine', headline: 'short_sleep', cut: { sets: true } },
    });
  });

  it('speaks of food only from 15:00, with a known and empty log', () => {
    const food = { trainingPending: false };
    expect(kind({ ...food, minuteOfDay: 14 * 60 + 59 })).toBeNull();
    expect(kind({ ...food, minuteOfDay: 15 * 60 })).toBe('food');
    expect(kind({ ...food, foodLogged: true })).toBeNull();
    expect(kind({ ...food, foodLogged: null })).toBeNull();
    expect(kind({ ...food, flags: ['ed_soft_stop'] })).toBeNull();
  });

  it('never speaks of load in pregnancy, nor asks for training with an eating-disorder signal', () => {
    expect(kind({ loadState: 'above', flags: ['ed_soft_stop'] })).toBeNull();
    expect(kind({ flags: ['ed_soft_stop'] })).toBeNull();
    expect(kind({ loadState: 'above', flags: ['pregnancy'] })).toBe('training');
  });

  it('shows nothing in the place of a hidden one', () => {
    expect(kind({ hidden: ['training'] })).toBeNull();
    expect(kind({ hidden: ['food'] })).toBe('training');
  });
});
