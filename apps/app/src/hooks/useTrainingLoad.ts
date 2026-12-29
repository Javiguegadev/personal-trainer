import type { Profile } from '@pt/contracts';
import { effortQuestion, loadView, trainingLoad } from '@pt/core';
import { useMemo } from 'react';
import { useWorkouts } from '@/lib/api';
import { useTodayPrefs } from '@/lib/todayPrefs';
import { useToday } from './useToday';

/** The training load of the last 7 days (spec 039 AC13–AC17), from the cached workouts. */
export function useTrainingLoad(profile: Profile) {
  const today = useToday();
  const query = useWorkouts(today);
  const { effortPutOff } = useTodayPrefs();
  const view = loadView(profile.safetyFlags);
  const workouts = query.data;
  const load = useMemo(
    () => (workouts && view !== 'hidden' ? trainingLoad(workouts, today) : null),
    [workouts, view, today],
  );
  return {
    query,
    today,
    view,
    load,
    /** The imported workout Today asks about; the answer only serves the comparison. */
    question: effortQuestion(workouts ?? [], today, effortPutOff, profile.safetyFlags),
  };
}
