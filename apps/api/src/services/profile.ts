import { CONSENT_VERSION, type MeResponse, type ProfileInput } from '@pt/contracts';
import { softStopStatus, type ProfileEvaluation } from '@pt/core';
import type { Deps, MeRecord } from '../deps';

/** Persists an evaluated profile (AC10, AC16). Returns the fresh `/me` view. */
export async function saveProfile(
  deps: Deps,
  userId: string,
  input: ProfileInput,
  evaluation: Extract<ProfileEvaluation, { kind: 'ok' }>,
): Promise<MeResponse> {
  await deps.store.saveProfile(
    userId,
    {
      profile: {
        sex: input.sex,
        birthDate: input.birthDate,
        heightCm: input.heightCm,
        weightKg: input.weightKg,
        targetWeightKg: input.targetWeightKg,
        jobActivity: input.jobActivity,
        plannedActivities: input.plannedActivities,
        requestedGoal: input.goal,
        goal: evaluation.safety.appliedGoal,
        trainingFocus: input.trainingFocus,
        safetyFlags: evaluation.flags,
        injuries: input.injuries?.trim() || null,
        units: input.units,
        locale: input.locale,
      },
      dietaryPrefs: input.dietaryPrefs,
      targets: evaluation.targets,
      today: input.today,
    },
    deps.now(),
  );
  return toMeResponse(userId, await deps.store.getMe(userId), deps.now());
}

/** The `/me` view; `now` (the server clock) opens and closes the soft-stop windows (spec 017 AC2). */
export function toMeResponse(userId: string, record: MeRecord, now: Date): MeResponse {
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
    targetOverride: null,
  };
}
