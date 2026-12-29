import {
  HEALTH_IMPORT_LIMITS,
  type HealthImportRequest,
  type HealthPlatform,
  type HrvMethod,
  type HealthWorkout,
} from '@pt/contracts';
import { heartDays, type HealthReading } from './heart';
import { mainNightsByDay, type HealthDayClock, type HealthSleepSample } from './sleep';
import { dailyWeights, type HealthWeightSample } from './weight';
import { toHealthWorkout, type HealthWorkoutNameKey, type RawHealthWorkout } from './workouts';

/** The samples a sync read from the store, normalised; `weights` null when weight is not read (AC3). */
export interface HealthStoreRead {
  sleep: readonly HealthSleepSample[];
  weights: readonly HealthWeightSample[] | null;
  workouts: readonly RawHealthWorkout[];
  /** Resting heart rate and variability; left out when heart data is not read (spec 040 AC1). */
  heart?: {
    resting: readonly HealthReading[];
    hrv: { method: HrvMethod; readings: readonly HealthReading[] };
  };
}

const validId = (id: string) => id.length > 0 && id.length <= HEALTH_IMPORT_LIMITS.externalIdMax;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The bodies of `POST /me/health/import` for one sync (spec 027 AC4): one value per day from
 * `firstDay` to today and one summary per workout (raw samples never leave the phone), plus the
 * workouts the store deleted. `firstDay` null sends only the deletions. More workouts or deletions
 * than one request takes go in the next ones, oldest first; the days go in the first. Empty when there
 * is nothing to send.
 */
export function buildHealthImportRequests(input: {
  platform: HealthPlatform;
  read: HealthStoreRead;
  firstDay: string | null;
  deletedWorkoutIds: readonly string[];
  today: string;
  recordedAt: string;
  clock: HealthDayClock;
  nameOf: (key: HealthWorkoutNameKey) => string;
  /** `zoneMaxHeartRate` of the user (spec 040 AC11). */
  maxHr?: number | null;
}): HealthImportRequest[] {
  const { firstDay, today } = input;
  const inRange = (day: string) => firstDay !== null && day >= firstDay && day <= today;

  const nights = mainNightsByDay(input.read.sleep, input.clock).filter((d) => inRange(d.localDate));
  const sleep = nights.map(({ localDate, minutes, endedAt, night }) => ({
    localDate,
    minutes,
    endedAt,
    night,
  }));
  const heart = input.read.heart
    ? heartDays({ ...input.read.heart, nights, clock: input.clock }).filter((d) =>
        inRange(d.localDate),
      )
    : [];
  const weights = input.read.weights
    ? dailyWeights(input.read.weights, input.clock).filter((d) => inRange(d.localDate))
    : [];

  const byId = new Map<string, HealthWorkout>();
  for (const raw of input.read.workouts) {
    if (!validId(raw.externalId) || byId.has(raw.externalId)) continue;
    const workout = toHealthWorkout(
      input.platform,
      raw,
      input.clock,
      input.nameOf,
      input.maxHr ?? null,
    );
    if (workout && inRange(workout.localDate)) byId.set(raw.externalId, workout);
  }
  const workouts = [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  // A store id the same read still has was not deleted (a delete and a new copy with the same id).
  const deleted = [...new Set(input.deletedWorkoutIds)].filter(
    (id) => validId(id) && !byId.has(id),
  );

  const workoutChunks = chunks(workouts, HEALTH_IMPORT_LIMITS.workoutsMax);
  const deletedChunks = chunks(deleted, HEALTH_IMPORT_LIMITS.deletedWorkoutIdsMax);
  const count = Math.max(workoutChunks.length, deletedChunks.length, 1);
  if (sleep.length + weights.length + workouts.length + deleted.length + heart.length === 0)
    return [];

  return Array.from({ length: count }, (_, i) => ({
    platform: input.platform,
    sleep: i === 0 ? sleep : [],
    weights: i === 0 ? weights : [],
    workouts: workoutChunks[i] ?? [],
    deletedWorkoutIds: deletedChunks[i] ?? [],
    ...(i === 0 && heart.length > 0 ? { heartDays: heart } : {}),
    recordedAt: input.recordedAt,
    today,
  }));
}
