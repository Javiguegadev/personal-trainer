import type { Locale, Units, Workout } from '@pt/contracts';
import { formatNumber } from '../format';
import { METRES_PER_MILE } from '../health/display';

/** Limits of a pace (spec 042 Safety): outside them the distance or the time is wrong, and nothing shows. */
export const PACE = {
  minDistanceM: 500,
  /** The log keeps whole minutes: in a shorter workout the rounding would show in the pace. */
  minMinutes: 10,
  /** Running and walking, in minutes per km. */
  minPerKmMin: 2,
  minPerKmMax: 30,
  /** Cycling. */
  kmPerHourMin: 3,
  kmPerHourMax: 80,
} as const;

export type Pace =
  | { kind: 'pace'; secondsPerUnit: number; unit: 'km' | 'mi' }
  | { kind: 'speed'; perHour: number; unit: 'km' | 'mi' };

/**
 * The mean pace of a run or a walk, or the mean speed of a ride (AC13), over the minutes of the workout.
 * Null for any other activity, and for a workout the user logged: its minutes are typed and its distance is
 * the watch's, so they may not be of the same stretch.
 */
export function paceOf(
  workout: Pick<Workout, 'activity' | 'minutes' | 'importPlatform'>,
  distanceM: number | null,
  units: Units,
): Pace | null {
  const { activity, minutes, importPlatform } = workout;
  // Not `inputMethod`: answering the effort changes it, and the pace would go.
  if (importPlatform === null) return null;
  if (distanceM === null || distanceM < PACE.minDistanceM || minutes < PACE.minMinutes) return null;
  const unit = units === 'imperial' ? 'mi' : 'km';
  const perUnit = distanceM / (unit === 'mi' ? METRES_PER_MILE : 1000);
  const km = distanceM / 1000;
  if (activity === 'running' || activity === 'walking') {
    const minPerKm = minutes / km;
    return minPerKm < PACE.minPerKmMin || minPerKm > PACE.minPerKmMax
      ? null
      : { kind: 'pace', secondsPerUnit: Math.round((minutes * 60) / perUnit), unit };
  }
  if (activity === 'cycling') {
    const kmPerHour = km / (minutes / 60);
    return kmPerHour < PACE.kmPerHourMin || kmPerHour > PACE.kmPerHourMax
      ? null
      : { kind: 'speed', perHour: perUnit / (minutes / 60), unit };
  }
  return null;
}

/** "5:59 min/km", "24,3 km/h" or "15.1 mph". */
export function formatPace(pace: Pace, locale: Locale): string {
  if (pace.kind === 'speed') {
    return `${formatNumber(pace.perHour, locale, 1)} ${pace.unit === 'mi' ? 'mph' : 'km/h'}`;
  }
  const seconds = String(pace.secondsPerUnit % 60).padStart(2, '0');
  return `${Math.floor(pace.secondsPerUnit / 60)}:${seconds} min/${pace.unit}`;
}
