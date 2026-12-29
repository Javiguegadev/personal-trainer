import type {
  HealthImportRequest,
  HealthMetricsResponse,
  HealthWorkoutMetrics,
  SafetyFlag,
} from '@pt/contracts';
import { computeAge } from '../dates';
import { emptyMetrics, estimatedMaxHeartRate } from './heart';

/** What the profile says about reading health data. */
export interface HealthReader {
  safetyFlags: readonly SafetyFlag[];
  birthDate: string;
  today: string;
}

/** What may be read; sleep and workouts always are (spec 027). */
export interface HealthReadTypes {
  weight: boolean;
  /** Resting heart rate, variability and the heart rate inside workouts (spec 040). */
  heart: boolean;
  distance: boolean;
}

const ADULT = 18;

/**
 * With `ed_soft_stop`, no weight, heart data or distance; under 18, no heart data (spec 040 AC1). Decided on
 * every sync, by the device before it asks and by the API whatever the device sends (AC20).
 */
export function healthReadTypes(reader: HealthReader): HealthReadTypes {
  const quiet = reader.safetyFlags.includes('ed_soft_stop');
  const minor =
    reader.safetyFlags.includes('teen_limited') ||
    !(computeAge(reader.birthDate, reader.today) >= ADULT);
  return { weight: !quiet, heart: !quiet && !minor, distance: !quiet };
}

/** The maximum the zones use, or null when there are none: pregnancy, or no heart data (AC11). */
export function zoneMaxHeartRate(reader: HealthReader): number | null {
  if (!healthReadTypes(reader).heart || reader.safetyFlags.includes('pregnancy')) return null;
  return estimatedMaxHeartRate(computeAge(reader.birthDate, reader.today));
}

function allowedMetrics<T extends HealthWorkoutMetrics>(
  metrics: T,
  types: HealthReadTypes,
  zones: boolean,
): T {
  return {
    ...metrics,
    distanceM: types.distance ? metrics.distanceM : null,
    avgHr: types.heart ? metrics.avgHr : null,
    maxHr: types.heart ? metrics.maxHr : null,
    zones: types.heart && zones ? metrics.zones : null,
  };
}

/**
 * The import without the values this user may not send (AC20): what is stored of them stays. After the
 * 18th birthday, the heart values of the days before it stay out too.
 */
export function allowedHealthImport(
  request: HealthImportRequest,
  reader: HealthReader,
): HealthImportRequest {
  const types = healthReadTypes(reader);
  const zones = zoneMaxHeartRate(reader) !== null;
  const heartOn = (day: string) => types.heart && computeAge(reader.birthDate, day) >= ADULT;
  return {
    ...request,
    heartDays: types.heart ? request.heartDays?.filter((d) => heartOn(d.localDate)) : undefined,
    workouts: request.workouts.map(({ metrics, ...workout }) => {
      const allowed =
        metrics && allowedMetrics(metrics, { ...types, heart: heartOn(workout.localDate) }, zones);
      return allowed && !emptyMetrics(allowed) ? { ...workout, metrics: allowed } : workout;
    }),
  };
}

/**
 * What `GET /me/health/metrics` shows: values stored before a flag was raised are hidden, not deleted
 * (Safety). A day or a workout left with nothing is left out.
 */
export function visibleHealthMetrics(
  stored: HealthMetricsResponse,
  reader: HealthReader,
): HealthMetricsResponse {
  const types = healthReadTypes(reader);
  const zones = zoneMaxHeartRate(reader) !== null;
  return {
    days: stored.days
      .map((day) => (types.heart ? day : { ...day, restingHr: null, hrv: null }))
      .filter((day) => day.night !== null || day.restingHr !== null || day.hrv !== null),
    workouts: stored.workouts
      .map((workout) => allowedMetrics(workout, types, zones))
      .filter((workout) => !emptyMetrics(workout)),
  };
}
