import { CONSENT_VERSION, type MeResponse, type TargetOverride } from '@pt/contracts';
import { addDays, clientToday, effectiveTargets, softStopStatus, targetLimits } from '@pt/core';
import type { Deps, MeRecord, StoredTargetOverride } from '../deps';
import { toTargetOverride } from '../proposal-views';

/** The user's record with the targets in use (spec 022 AC17, D28, D37). */
export interface EffectiveMe extends MeRecord {
  /** The targets the profile computes, whichever are in use. */
  computedTargets: MeRecord['targets'];
  /** The override as `GET /me` shows it; null when none is in place (never set, or removed). */
  targetOverride: TargetOverride | null;
  /** The stored override, removed or not (the weekly review dates its start and end, D38). */
  storedOverride: StoredTargetOverride | null;
  /** The nutritionist's targets are the ones in use. */
  overrideApplied: boolean;
}

/**
 * The user's record with the targets in use: the nutritionist's override while it keeps the safety
 * rules as read (D37), else the computed targets. An override found unsafe is suspended now and stays
 * so (D29): the targets never flip back with a weight near a bound.
 */
export async function effectiveMe(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
): Promise<EffectiveMe> {
  const [me, stored] = await Promise.all([
    deps.store.getMe(userId),
    deps.store.getTargetOverride(userId),
  ]);
  const plain: EffectiveMe = {
    ...me,
    computedTargets: me.targets,
    targetOverride: null,
    storedOverride: stored,
    overrideApplied: false,
  };
  if (!stored || stored.removedAt !== null || !me.profile) return plain;
  if (stored.suspendedAt !== null) return { ...plain, targetOverride: toTargetOverride(stored) };

  const now = deps.now();
  const today = clientToday(now, me.profile.week.dayStartMinute);
  // The weight log of the last 7 days: the low-BMI recovery rule reads it (spec 003 AC12).
  const { weights } = await deps.store.getSafetyContext(userId, addDays(today, -6));
  const limits = targetLimits(me.profile, today, weights);
  const inUse = effectiveTargets({ computed: me.targets, override: stored, limits });
  let override = stored;
  if (inUse.suspendNow) {
    await deps.store.suspendTargetOverride(userId, now);
    override = { ...stored, suspendedAt: now.toISOString() };
  }
  return {
    ...plain,
    targets: inUse.targets,
    targetOverride: toTargetOverride(override),
    overrideApplied: inUse.applied,
  };
}

/** The `/me` view; `now` (the server clock) opens and closes the soft-stop windows (spec 017 AC2). */
export function toMeResponse(
  userId: string,
  record: MeRecord & { targetOverride?: TargetOverride | null },
  now: Date,
): MeResponse {
  return {
    userId,
    // An older version of the consent text no longer counts: the app asks again (spec 002 AC14).
    consent: {
      healthData: record.consentVersion === CONSENT_VERSION,
      version: record.consentVersion,
    },
    onboardingCompleted: record.profile?.onboardingCompletedAt != null,
    profile: record.profile,
    dietaryPrefs: record.dietaryPrefs,
    targets: record.targets,
    softStop: softStopStatus(record.safetyEvents, record.profile?.safetyFlags ?? [], now),
    targetOverride: record.targetOverride ?? null,
  };
}

/** The `/me` view with the targets in use. */
export async function meView(deps: Pick<Deps, 'store' | 'now'>, userId: string) {
  return toMeResponse(userId, await effectiveMe(deps, userId), deps.now());
}

/**
 * When the override applied, as UTC days (the targets history is dated so too, spec 014): from the
 * day it was set to the day it was suspended or removed. Null when there never was one.
 */
export function overridePeriod(
  stored: StoredTargetOverride | null,
): { kcal: number; fromDate: string; toDate: string | null } | null {
  if (!stored) return null;
  const ends = [stored.suspendedAt, stored.removedAt].filter((at): at is string => at !== null);
  const endedAt = ends.sort()[0] ?? null;
  return {
    kcal: stored.kcal,
    fromDate: stored.setAt.slice(0, 10),
    toDate: endedAt?.slice(0, 10) ?? null,
  };
}

/** `DELETE /me/target-override` ("Volver a mis objetivos calculados", AC17): the computed targets. */
export async function removeTargetOverride(deps: Pick<Deps, 'store' | 'now'>, userId: string) {
  await deps.store.removeTargetOverride(userId, deps.now());
  return meView(deps, userId);
}
