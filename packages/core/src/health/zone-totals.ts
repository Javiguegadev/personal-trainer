import {
  HEALTH_IMPORT_LIMITS,
  type HealthMetricsWorkout,
  type SafetyFlag,
  type Workout,
} from '@pt/contracts';
import { daysBetween } from '../dates';
import { loadView } from '../training/load';
import { TRAINING_MONTH } from '../training/month';

export interface ZoneTotals {
  /** The seconds in each of the five zones. */
  seconds: number[];
  /** The workouts with zones they come from. */
  workouts: number;
}

/**
 * The time in each heart rate zone over the last 30 days (spec 042 AC8), added up without a target. `metrics`
 * come through `visibleHealthMetrics`, which has no zones under 18, in pregnancy or with `ed_soft_stop`.
 * The day is the log's: the user may have moved the workout. Null without any time in a zone.
 */
export function zoneTotals(
  workouts: readonly Pick<Workout, 'id' | 'localDate'>[],
  metrics: readonly Pick<HealthMetricsWorkout, 'workoutId' | 'zones'>[],
  today: string,
  flags: readonly SafetyFlag[],
): ZoneTotals | null {
  if (loadView(flags) !== 'full' || flags.includes('teen_limited')) return null;
  const zonesOf = new Map(metrics.map((m) => [m.workoutId, m.zones]));
  const measured = workouts.flatMap((w) => {
    const age = daysBetween(w.localDate, today);
    const zones = age >= 0 && age < TRAINING_MONTH.days ? zonesOf.get(w.id) : null;
    return zones ? [zones.seconds] : [];
  });
  const seconds = Array.from({ length: HEALTH_IMPORT_LIMITS.heartZones }, (_, zone) =>
    measured.reduce((sum, own) => sum + (own[zone] ?? 0), 0),
  );
  return seconds.some((s) => s > 0) ? { seconds, workouts: measured.length } : null;
}
