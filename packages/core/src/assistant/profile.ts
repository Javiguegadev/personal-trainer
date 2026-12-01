import type { Goal, Profile, SafetyFlag, Targets, TargetsBreakdown } from '@pt/contracts';
import { evaluateStoredProfile, sameTargets } from '../profile/evaluate';
import type { WeightPoint } from '../weight/trend';

/**
 * The numbers behind the stored targets, for the assistant's slice (spec 015 AC5): the stored profile
 * evaluated again today. Null without targets, for a profile from before spec 002 without a job, or when
 * today's evaluation gives other targets than the stored ones (a birthday since the last save): a
 * breakdown of other numbers would let an answer explain targets the user does not see.
 */
export function assistantBreakdown(
  profile: Profile,
  targets: Targets | null,
  today: string,
  /** The weight log of at least the last 7 days (the low-BMI recovery rule). */
  weights: readonly WeightPoint[],
): TargetsBreakdown | null {
  const { jobActivity } = profile;
  if (targets === null || jobActivity === null) return null;
  const evaluation = evaluateStoredProfile(
    { ...profile, jobActivity },
    profile.weightKg,
    today,
    weights,
  );
  if (evaluation.kind !== 'ok' || !sameTargets(targets, evaluation.targets)) return null;
  return evaluation.breakdown;
}

/** What the profile becomes when the assistant raises `ed_soft_stop` (spec 015 AC11). */
export interface EdSoftStopChange {
  /** The goal applied after the safety rules (no deficit). */
  goal: Goal;
  safetyFlags: SafetyFlag[];
  /** Absent: the targets row stays. Otherwise it is closed and these are inserted (null = none). */
  targets?: Targets | null;
}

/**
 * The stored profile with the sticky `ed_soft_stop` (spec 015 AC11), evaluated again as a profile save
 * does: no deficit, and spec 003 AC11 hides the numbers. Null when the flag is already set. A profile
 * that cannot be evaluated (from before spec 002, without a job) keeps no targets: no number is shown
 * with the flag anyway, and a stored deficit must not stay.
 */
export function profileWithEdSoftStop(
  profile: Profile,
  targets: Targets | null,
  today: string,
  weights: readonly WeightPoint[],
): EdSoftStopChange | null {
  if (profile.safetyFlags.includes('ed_soft_stop')) return null;
  const safetyFlags: SafetyFlag[] = [...profile.safetyFlags, 'ed_soft_stop'];
  const { jobActivity } = profile;
  const evaluation =
    jobActivity === null
      ? null
      : evaluateStoredProfile(
          { ...profile, jobActivity, safetyFlags },
          profile.weightKg,
          today,
          weights,
        );
  if (evaluation === null || evaluation.kind !== 'ok') {
    return {
      goal: profile.goal === 'lose' ? 'maintain' : profile.goal,
      safetyFlags,
      targets: null,
    };
  }
  return {
    goal: evaluation.safety.appliedGoal,
    safetyFlags: evaluation.flags,
    ...(sameTargets(targets, evaluation.targets) ? {} : { targets: evaluation.targets }),
  };
}
