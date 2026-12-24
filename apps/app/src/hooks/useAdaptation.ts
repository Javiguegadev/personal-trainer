import type { Profile } from '@pt/contracts';
import { adaptationOffered } from '@pt/core';
import { useEntitlements, useTrainingAdaptation } from '@/lib/api';
import { useToday } from './useToday';

/**
 * The weekly training proposal and the lighter week (spec 031), asked only when the plan has it and
 * neither pregnancy nor `ed_soft_stop` rules it out (AC1, AC15). `data` is undefined then, and while it
 * loads; offline it is the last one received (AC16).
 */
export function useAdaptation(profile: Profile | null | undefined) {
  const today = useToday();
  const entitlements = useEntitlements();
  const cap = entitlements.data?.features.training_adaptation?.cap ?? 0;
  const offered = !!profile && cap > 0 && adaptationOffered(profile.safetyFlags);
  const query = useTrainingAdaptation(today, { enabled: offered });
  return { offered, query, data: offered ? query.data : undefined };
}
