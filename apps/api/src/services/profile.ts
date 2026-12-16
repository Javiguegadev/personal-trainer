import type { MeResponse, ProfileInput } from '@pt/contracts';
import type { ProfileEvaluation } from '@pt/core';
import type { Deps } from '../deps';
import { meView } from './targets';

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
  return meView(deps, userId);
}
