import { describe, expect, it } from 'vitest';
import { evaluateStoredProfile } from '../profile/evaluate';
import { assistantBreakdown, profileWithEdSoftStop } from './profile';
import { TODAY, WEIGHTS, profile } from './test-fixtures';

function stored(p = profile()) {
  const evaluation = evaluateStoredProfile(
    { ...p, jobActivity: p.jobActivity ?? 'sedentary' },
    p.weightKg,
    TODAY,
    WEIGHTS,
  );
  if (evaluation.kind !== 'ok') throw new Error('fixture profile must not be blocked');
  return evaluation;
}

describe('assistantBreakdown (AC5)', () => {
  it('gives the numbers behind the stored targets', () => {
    const evaluation = stored();
    expect(assistantBreakdown(profile(), evaluation.targets, TODAY, WEIGHTS)).toEqual(
      evaluation.breakdown,
    );
  });

  it('gives none when the stored targets are not the ones the profile gives today', () => {
    const { targets } = stored();
    const older = { ...targets!, kcal: targets!.kcal + 50 };
    expect(assistantBreakdown(profile(), older, TODAY, WEIGHTS)).toBeNull();
  });

  it('gives none without stored targets or without a job', () => {
    expect(assistantBreakdown(profile(), null, TODAY, WEIGHTS)).toBeNull();
    const { targets } = stored();
    expect(assistantBreakdown(profile({ jobActivity: null }), targets, TODAY, WEIGHTS)).toBeNull();
  });
});

describe('profileWithEdSoftStop (AC11)', () => {
  it('sets the flag and recomputes the targets without a deficit, as a profile save', () => {
    const p = profile();
    const before = stored(p).targets;
    const change = profileWithEdSoftStop(p, before, TODAY, WEIGHTS);
    expect(change).not.toBeNull();
    expect(change!.safetyFlags).toContain('ed_soft_stop');
    expect(change!.goal).toBe('maintain');
    const after = stored(profile({ safetyFlags: ['ed_soft_stop'] })).targets;
    expect(change!.targets).toEqual(after);
    expect(after!.kcal).toBeGreaterThan(before!.kcal);
  });

  it('keeps the other stored flags', () => {
    const p = profile({ safetyFlags: ['medical_condition'] });
    const change = profileWithEdSoftStop(p, stored(p).targets, TODAY, WEIGHTS);
    expect(change!.safetyFlags).toEqual(
      expect.arrayContaining(['ed_soft_stop', 'medical_condition']),
    );
  });

  it('leaves the targets row alone when the numbers do not change', () => {
    const p = profile({ requestedGoal: 'maintain', goal: 'maintain' });
    const change = profileWithEdSoftStop(p, stored(p).targets, TODAY, WEIGHTS);
    expect(change!.safetyFlags).toContain('ed_soft_stop');
    expect(change).not.toHaveProperty('targets');
  });

  it('changes nothing when the flag is already set (sticky)', () => {
    const p = profile({ safetyFlags: ['ed_soft_stop'], goal: 'maintain' });
    expect(profileWithEdSoftStop(p, stored(p).targets, TODAY, WEIGHTS)).toBeNull();
  });

  it('closes the targets of a profile without a job, which cannot be evaluated', () => {
    const p = profile({ jobActivity: null });
    const change = profileWithEdSoftStop(p, stored(profile()).targets, TODAY, WEIGHTS);
    expect(change).toEqual({ goal: 'maintain', safetyFlags: ['ed_soft_stop'], targets: null });
  });
});
