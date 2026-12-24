import type { DailyCheckin, Profile, Readiness } from '@pt/contracts';
import {
  checkinSleepSource,
  checkinToRequest,
  dayReadiness,
  latestPerDay,
  todayTraining,
  usualSleep,
  type CheckinAnswers,
  type ReadinessPlan,
} from '@pt/core';
import { useMemo } from 'react';
import {
  useCheckins,
  useDeleteCheckin,
  usePlan,
  useProgram,
  useSaveCheckin,
  useWorkouts,
} from '@/lib/api';
import { rememberShiftHours } from '@/lib/checkinPrefs';
import { profileActivities } from '@/lib/week';
import { useToday } from './useToday';

/**
 * The cached check-ins (spec 011), one per day, oldest first. Every screen reads this one list, so it
 * works offline and an optimistic write shows everywhere at once (AC14).
 */
export function useCheckinList() {
  const today = useToday();
  const query = useCheckins(today);
  const checkins = useMemo(() => latestPerDay(query.data ?? []), [query.data]);
  // Known: loaded, or there is nothing to wait for (offline with no copy, or an error).
  const settled = query.data !== undefined || query.fetchStatus !== 'fetching';
  return { query, checkins, today, settled };
}

/** Today's check-in and readiness, computed on the device from the cached list (AC6). */
export function useTodayReadiness(): {
  checkin: DailyCheckin | null;
  readiness: Readiness;
  checkins: DailyCheckin[];
  today: string;
  settled: boolean;
} {
  const { checkins, today, settled } = useCheckinList();
  return useMemo(() => {
    const checkin = checkins.find((c) => c.localDate === today) ?? null;
    const readiness = dayReadiness(checkin, usualSleep(checkins, today));
    return { checkin, readiness, checkins, today, settled };
  }, [checkins, today, settled]);
}

/**
 * Today's plan as the readiness line reads it (AC9): the routine session due today (the one "Empezar"
 * would start, spec 010 AC17) and the activities of today's weekday; on a day with planned sessions,
 * the pending planned ones instead (spec 013 AC15).
 */
export function useTodayPlan(profile: Profile): ReadinessPlan {
  const today = useToday();
  const program = useProgram();
  const log = useWorkouts(today);
  const plan = usePlan(today);
  // The same plan the assistant's context reads on the server (spec 015).
  return todayTraining({
    today,
    activities: profileActivities(profile),
    program: program.data ?? null,
    workouts: log.data ?? [],
    planned: plan.data?.workouts ?? [],
  }).readinessPlan;
}

/**
 * The day's sleep as imported from Apple Health or Health Connect and not changed since (spec 027
 * AC9): the form shows it under its chip and saves it with its source while the minutes stay.
 */
export function importedSleepOf(own: DailyCheckin | null | undefined): number | null {
  return own?.source === 'health_import' ? own.sleepMinutes : null;
}

/** Saving and deleting a check-in: optimistic, queued offline in its own scope (AC14). */
export function useCheckinActions() {
  const today = useToday();
  const save = useSaveCheckin();
  const remove = useDeleteCheckin();
  const now = () => new Date().toISOString();
  return {
    /** `own` is the day's stored check-in: an imported sleep the user left as it was stays imported. */
    save(localDate: string, answers: CheckinAnswers, own?: DailyCheckin | null) {
      const { workShift, shiftStartMinute, shiftEndMinute } = answers;
      if (
        workShift !== null &&
        workShift !== 'off' &&
        shiftStartMinute !== null &&
        shiftEndMinute !== null
      ) {
        // The hours chosen for a shift kind prefill it next time (AC3).
        rememberShiftHours(workShift, { startMinute: shiftStartMinute, endMinute: shiftEndMinute });
      }
      const sleepSource = checkinSleepSource(own ?? undefined, answers);
      save.mutate({
        localDate,
        ...checkinToRequest(answers, { recordedAt: now(), today, sleepSource }),
      });
    },
    remove(localDate: string) {
      remove.mutate({ localDate, recordedAt: now(), today });
    },
  };
}
