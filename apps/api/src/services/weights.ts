import type { TargetsChange, WeightSaveResponse } from '@pt/contracts';
import { addDays, applyLatestWeight, targetsOnly } from '@pt/core';
import type { Deps, LatestWeightFollow, WeightState, WeightWrite } from '../deps';
import { effectiveMe } from './targets';

/**
 * How the profile follows the user's most recent weight (spec 003 AC10–AC13), for any write that may
 * change it: a weight, a health import, the deletion of imported data. `targetsChange()` gives what
 * `decide` applied, once the store has run it.
 */
export function latestWeightFollow(today: string): LatestWeightFollow & {
  targetsChange: () => TargetsChange | null;
} {
  let targetsChange: TargetsChange | null = null;
  const decide = ({ profile, targets, latest, recent }: WeightState) => {
    const change = applyLatestWeight(
      profile,
      targets && targetsOnly(targets),
      latest,
      today,
      recent,
    );
    if (!change) return null;
    targetsChange = change.targetsChange;
    return {
      weightKg: change.weightKg,
      goal: change.goal,
      safetyFlags: change.safetyFlags,
      ...(change.targetsChange ? { newTargets: change.targetsChange.current } : {}),
    };
  };
  // The last 7 days: the low-BMI recovery rule reads their average (AC12).
  return { recentFrom: addDays(today, -6), decide, targetsChange: () => targetsChange };
}

/** Under the nutritionist's targets (spec 022 AC17) the computed ones change out of sight. */
export async function visibleTargetsChange(
  deps: Deps,
  userId: string,
  change: TargetsChange | null,
): Promise<TargetsChange | null> {
  if (change && (await effectiveMe(deps, userId)).overrideApplied) return null;
  return change;
}

/**
 * Stores or deletes a weight entry and, when the user's most recent weight changed, evaluates the profile
 * again with it (spec 003 AC10–AC13). Returns null when the user has no profile yet.
 */
export async function writeWeight(
  deps: Deps,
  userId: string,
  write: Omit<WeightWrite, 'recentFrom'>,
  today: string,
): Promise<WeightSaveResponse | null> {
  const follow = latestWeightFollow(today);
  const result = await deps.store.writeWeight(
    userId,
    { ...write, recentFrom: follow.recentFrom },
    follow.decide,
    deps.now(),
  );
  if (!result) return null;
  return {
    entry: result.entry,
    targetsChange: await visibleTargetsChange(deps, userId, follow.targetsChange()),
  };
}
