import type { Profile, Workout } from '@pt/contracts';
import { formatDistance, workoutRecordCount } from '@pt/core';
import { useMemo } from 'react';
import { useHealthMetricsView } from '@/hooks/useHealthMetrics';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useExerciseLookups } from '@/hooks/useTraining';
import { usePendingTrainingIds, useWorkouts } from '@/lib/api';
import { WorkoutRow } from './WorkoutRow';

/** Rows of the history, each with its records and the distance of the watch (spec 042 AC11). */
export function WorkoutList({ workouts, profile }: { workouts: Workout[]; profile: Profile }) {
  const { locale } = useI18n();
  const today = useToday();
  const log = useWorkouts(today).data ?? workouts;
  const { statsList } = useExerciseLookups();
  const pendingIds = usePendingTrainingIds();
  const metrics = useHealthMetricsView().data;
  const distances = useMemo(
    () => new Map(metrics?.workouts.map((m) => [m.workoutId, m.distanceM])),
    [metrics],
  );
  return workouts.map((workout) => {
    const distanceM = distances.get(workout.id) ?? null;
    return (
      <WorkoutRow
        key={workout.id}
        workout={workout}
        today={today}
        records={workoutRecordCount(workout, log, statsList, profile.safetyFlags)}
        distance={distanceM === null ? null : formatDistance(distanceM, profile.units, locale)}
        pending={pendingIds.includes(workout.id)}
      />
    );
  });
}
