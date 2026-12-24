import type { Profile } from '@pt/contracts';
import { programGym, workoutProgramAiOffered } from '@pt/core';
import { useEntitlements } from '@/lib/api';
import { profileActivities } from '@/lib/week';

/**
 * Whether "Crear programa con IA" and "Cambiar con IA" show (spec 030 AC1, AC4): a plan with AI
 * programs (none on `beta`), gym days in the typical week, and neither pregnancy nor `ed_soft_stop`.
 * Hidden while the entitlements load, so nothing appears and then goes.
 */
export function useProgramAiEntry(profile: Profile): boolean {
  const entitlements = useEntitlements();
  const cap = entitlements.data?.features.workout_program?.cap ?? 0;
  return (
    cap > 0 &&
    workoutProgramAiOffered(profile.safetyFlags) &&
    programGym(profileActivities(profile)) !== null
  );
}
