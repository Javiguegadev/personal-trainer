import type {
  HealthImportedDeleteResponse,
  HealthImportRequest,
  HealthImportResponse,
} from '@pt/contracts';
import { healthImportResponse, planHealthImport } from '@pt/core';
import type { Deps } from '../deps';
import { latestWeightFollow, visibleTargetsChange } from './weights';

/**
 * `POST /me/health/import` (spec 027 AC17): the write rules of `planHealthImport`, applied by the store
 * in one transaction. With the numbers-hidden mode no imported weight is used (AC10), whenever the
 * device was connected; a minor's imported weights all wait for a tap (D17). Returns null when the user has no profile yet.
 */
export async function importHealth(
  deps: Deps,
  userId: string,
  request: HealthImportRequest,
): Promise<HealthImportResponse | null> {
  const follow = latestWeightFollow(request.today);
  const result = await deps.store.importHealth(
    userId,
    request,
    ({ safetyFlags, ...state }) =>
      planHealthImport(request, {
        ...state,
        weightsIgnored: safetyFlags.includes('ed_soft_stop'),
        holdAllWeights: safetyFlags.includes('teen_limited'),
      }),
    follow,
    deps.now(),
  );
  if (!result) return null;
  return healthImportResponse(
    result.plan,
    await visibleTargetsChange(deps, userId, follow.targetsChange()),
  );
}

/** `DELETE /me/health/imported` (spec 027 AC6). Returns null when the user has no profile yet. */
export async function deleteImportedHealth(
  deps: Deps,
  userId: string,
  today: string,
): Promise<HealthImportedDeleteResponse | null> {
  const follow = latestWeightFollow(today);
  const result = await deps.store.deleteImportedHealth(userId, follow, deps.now());
  if (!result) return null;
  return {
    sleepDays: result.sleepDays,
    weights: result.weights,
    workouts: result.workouts,
    targetsChange: await visibleTargetsChange(deps, userId, follow.targetsChange()),
  };
}
