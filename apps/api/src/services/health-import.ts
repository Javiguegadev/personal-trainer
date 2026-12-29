import type {
  HealthImportedDeleteResponse,
  HealthImportRequest,
  HealthImportResponse,
  HealthMetricsQuery,
  HealthMetricsResponse,
} from '@pt/contracts';
import {
  allowedHealthImport,
  healthImportResponse,
  planHealthImport,
  visibleHealthMetrics,
} from '@pt/core';
import type { Deps } from '../deps';
import { latestWeightFollow, visibleTargetsChange } from './weights';

/**
 * `POST /me/health/import` (spec 027 AC17): the write rules of `planHealthImport`, applied by the store
 * in one transaction. With the numbers-hidden mode no imported weight is used (AC10), whenever the
 * device was connected, and heart values and distance follow `healthReadTypes` whatever the device sends
 * (spec 040 AC20); a minor's imported weights all wait for a tap (D17). Returns null when the user has no profile yet.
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
    ({ safetyFlags, birthDate, ...state }) =>
      planHealthImport(
        allowedHealthImport(request, { safetyFlags, birthDate, today: request.today }),
        {
          ...state,
          weightsIgnored: safetyFlags.includes('ed_soft_stop'),
          holdAllWeights: safetyFlags.includes('teen_limited'),
        },
      ),
    follow,
    deps.now(),
  );
  if (!result) return null;
  return healthImportResponse(
    result.plan,
    await visibleTargetsChange(deps, userId, follow.targetsChange()),
  );
}

/**
 * `GET /me/health/metrics` (spec 040): the nights, heart values and workout metrics of a range. Returns
 * null when the user has no profile yet. No AI context and no professional's route reads it (ADR 010).
 */
export async function getHealthMetrics(
  deps: Deps,
  userId: string,
  { from, to }: HealthMetricsQuery,
): Promise<HealthMetricsResponse | null> {
  const [{ profile }, stored] = await Promise.all([
    deps.store.getMe(userId),
    deps.store.listHealthMetrics(userId, from, to),
  ]);
  if (!profile) return null;
  // The server's day is enough for an age.
  const today = deps.now().toISOString().slice(0, 10);
  return visibleHealthMetrics(stored, { ...profile, today });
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
