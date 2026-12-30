import { mealPhotosAllowed } from '@pt/core';
import { useMe } from '@/lib/api';
import { useToday } from './useToday';

/** Photos of meals show and can be added: not under 18 nor with `ed_soft_stop` (spec 043 AC12). */
export function useMealPhotosAllowed(): boolean {
  const today = useToday();
  const profile = useMe().data?.profile;
  if (!profile) return false;
  const { safetyFlags, birthDate } = profile;
  return mealPhotosAllowed({ safetyFlags, birthDate, today });
}
