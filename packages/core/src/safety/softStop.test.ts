import type { SafetyEvent } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { TODAY, WEIGHTS, profile } from '../assistant/test-fixtures';
import { evaluateStoredProfile } from '../profile/evaluate';
import {
  canLiftSoftStop,
  profileWithoutEdSoftStop,
  SOFT_STOP_RULES,
  softStopStatus,
} from './softStop';

const RAISED = '2026-11-20T10:00:00.000Z';
const at = (iso: string) => new Date(iso);
const hours = (h: number) => new Date(Date.parse(RAISED) + h * 3_600_000);

const event = (over: Partial<SafetyEvent> = {}): SafetyEvent => ({
  flag: 'ed_soft_stop',
  action: 'raised',
  source: 'assistant',
  createdAt: RAISED,
  ...over,
});

describe('softStopStatus (AC2, AC3, AC4, AC9)', () => {
  it('is null without the flag', () => {
    expect(softStopStatus([event()], [], hours(1))).toBeNull();
  });

  it('opens the undo for 24 hours and the lift 7 days after the raise', () => {
    expect(softStopStatus([event()], ['ed_soft_stop'], hours(1))).toEqual({
      raisedAt: RAISED,
      undoUntil: '2026-11-21T10:00:00.000Z',
      liftFrom: '2026-11-27T10:00:00.000Z',
    });
    expect(SOFT_STOP_RULES).toEqual({ undoHours: 24, liftDays: 7 });
  });

  it('closes the undo at 24 hours and opens the lift at 7 days', () => {
    expect(softStopStatus([event()], ['ed_soft_stop'], hours(24))).toEqual({
      raisedAt: RAISED,
      undoUntil: null,
      liftFrom: '2026-11-27T10:00:00.000Z',
    });
    expect(softStopStatus([event()], ['ed_soft_stop'], hours(7 * 24))).toEqual({
      raisedAt: RAISED,
      undoUntil: null,
      liftFrom: null,
    });
  });

  it('offers the undo once per account: never again after one was used (AC9)', () => {
    const events = [
      event({ createdAt: '2026-11-01T10:00:00.000Z' }),
      event({ action: 'lifted', source: 'undo', createdAt: '2026-11-01T12:00:00.000Z' }),
      event(),
    ];
    expect(softStopStatus(events, ['ed_soft_stop'], hours(1))).toEqual({
      raisedAt: RAISED,
      undoUntil: null,
      liftFrom: '2026-11-27T10:00:00.000Z',
    });
  });

  it('counts the 7 days from the latest raise, whatever the order of the rows', () => {
    const events = [
      event(),
      event({ action: 'lifted', source: 'user', createdAt: '2026-11-15T10:00:00.000Z' }),
      event({ createdAt: '2026-11-05T10:00:00.000Z' }),
    ];
    expect(softStopStatus(events, ['ed_soft_stop'], hours(2))?.raisedAt).toBe(RAISED);
    // A lift after 7 days does not use up the undo.
    expect(softStopStatus(events, ['ed_soft_stop'], hours(2))?.undoUntil).toBe(
      '2026-11-21T10:00:00.000Z',
    );
  });

  it('lets a flag from before spec 017 (nothing recorded) be lifted at once', () => {
    expect(softStopStatus([], ['ed_soft_stop'], hours(0))).toEqual({
      raisedAt: null,
      undoUntil: null,
      liftFrom: null,
    });
  });
});

describe('canLiftSoftStop (AC7)', () => {
  it('allows the undo only while it is open', () => {
    const status = softStopStatus([event()], ['ed_soft_stop'], hours(1));
    expect(canLiftSoftStop(status, 'undo')).toBe(true);
    expect(canLiftSoftStop(status, 'lift')).toBe(false);
  });

  it('allows the lift only from 7 days', () => {
    const early = softStopStatus([event()], ['ed_soft_stop'], hours(6 * 24));
    expect(canLiftSoftStop(early, 'lift')).toBe(false);
    expect(canLiftSoftStop(early, 'undo')).toBe(false);
    const late = softStopStatus([event()], ['ed_soft_stop'], hours(7 * 24));
    expect(canLiftSoftStop(late, 'lift')).toBe(true);
    expect(canLiftSoftStop(late, 'undo')).toBe(false);
  });

  it('allows nothing without the flag', () => {
    expect(canLiftSoftStop(null, 'undo')).toBe(false);
    expect(canLiftSoftStop(null, 'lift')).toBe(false);
  });

  it('uses the time it is given', () => {
    expect(canLiftSoftStop(softStopStatus([event()], ['ed_soft_stop'], at(RAISED)), 'undo')).toBe(
      true,
    );
  });
});

function evaluated(p = profile()) {
  const evaluation = evaluateStoredProfile(
    { ...p, jobActivity: p.jobActivity ?? 'sedentary' },
    p.weightKg,
    TODAY,
    WEIGHTS,
  );
  if (evaluation.kind !== 'ok') throw new Error('fixture profile must not be blocked');
  return evaluation;
}

describe('profileWithoutEdSoftStop (AC6, AC8)', () => {
  // As the raise left it: the user asked to lose, the safety rules applied maintenance.
  const raised = profile({
    requestedGoal: 'lose',
    goal: 'maintain',
    safetyFlags: ['ed_soft_stop'],
  });

  it('removes the flag and keeps maintenance: the deficit does not come back', () => {
    const change = profileWithoutEdSoftStop(raised, evaluated(raised).targets, TODAY, WEIGHTS);
    expect(change).not.toBeNull();
    expect(change!.safetyFlags).not.toContain('ed_soft_stop');
    expect(change!.requestedGoal).toBe('maintain');
    expect(change!.goal).toBe('maintain');
    // The maintenance numbers are the same, so the targets row stays.
    expect(change).not.toHaveProperty('targets');
  });

  it('keeps the goal the user asked for when it was not a loss', () => {
    const gain = profile({ requestedGoal: 'gain', goal: 'gain', safetyFlags: ['ed_soft_stop'] });
    const change = profileWithoutEdSoftStop(gain, evaluated(gain).targets, TODAY, WEIGHTS);
    expect(change!.requestedGoal).toBe('gain');
    expect(change!.goal).toBe('gain');
  });

  it('keeps the other protections', () => {
    const both = profile({
      requestedGoal: 'lose',
      goal: 'maintain',
      safetyFlags: ['ed_soft_stop', 'medical_condition'],
    });
    const change = profileWithoutEdSoftStop(both, evaluated(both).targets, TODAY, WEIGHTS);
    expect(change!.safetyFlags).toContain('medical_condition');
    expect(change!.safetyFlags).not.toContain('ed_soft_stop');
  });

  it('writes new targets when the stored ones are not the maintenance numbers', () => {
    const { targets } = evaluated(raised);
    const older = { ...targets!, kcal: targets!.kcal - 300 };
    const change = profileWithoutEdSoftStop(raised, older, TODAY, WEIGHTS);
    expect(change!.targets).toEqual(targets);
  });

  it('changes nothing without the flag', () => {
    const p = profile();
    expect(profileWithoutEdSoftStop(p, evaluated(p).targets, TODAY, WEIGHTS)).toBeNull();
  });

  it('gives a profile without a job no targets, as the raise did', () => {
    const noJob = profile({ jobActivity: null, goal: 'maintain', safetyFlags: ['ed_soft_stop'] });
    expect(profileWithoutEdSoftStop(noJob, null, TODAY, WEIGHTS)).toEqual({
      goal: 'maintain',
      requestedGoal: 'maintain',
      safetyFlags: [],
      targets: null,
    });
  });
});
