import { challengesStatus, weekStartOf } from '@pt/core';
import { useChallenges, useMe } from '@/lib/api';
import { useToday } from './useToday';

/**
 * The challenges and achievements to show (spec 036). `data` is null with an eating-disorder signal or for a
 * minor even if a copy is on the phone (AC13), and `week` when the copy is of an earlier week.
 */
export function useChallengeState() {
  const today = useToday();
  const profile = useMe({ enabled: false }).data?.profile ?? null;
  const allowed = challengesStatus(profile, true, today) === 'on';
  const query = useChallenges(today, { enabled: allowed });
  const data = allowed && query.data && query.data.status !== 'hidden' ? query.data : null;
  const week = data?.week?.weekStart === weekStartOf(today) ? data.week : null;
  return { query, data, week, allowed, today, flags: profile?.safetyFlags ?? [] };
}
