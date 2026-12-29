import {
  HEALTH_IMPORT_LIMITS,
  type CheckinSource,
  type DailyCheckin,
  type HealthHeldWeight,
  type HealthImportRequest,
  type HealthImportResponse,
  type HealthPlatform,
  type HealthWorkout,
  type RecordSource,
  type TargetsChange,
  type WorkoutInputMethod,
} from '@pt/contracts';
import { addDays, daysBetween } from '../dates';
import { checkClientDates } from '../profile/evaluate';
import { WEIGHT_CONFIRM_RATIO } from '../weight/form';
import { workoutsOverlap } from './workouts';

/**
 * The write rules of `POST /me/health/import` (spec 027 AC8, AC10–AC12, AC14, AC16, AC17): pure, used
 * by the API inside one transaction and by the mock backend. A typed value always wins, and nothing an
 * import writes resurrects what the user deleted.
 */

/** A check-in of one of the request's days, deleted ones (tombstones) included. */
export interface StoredCheckinForImport extends Pick<
  DailyCheckin,
  'localDate' | 'sleepMinutes' | 'stress' | 'workShift' | 'recordedAt'
> {
  source: CheckinSource;
  deleted: boolean;
}

/** A weight of the log. */
export interface StoredWeightForImport {
  localDate: string;
  weightKg: number;
  source: RecordSource;
}

/** A workout of the user, deleted ones (tombstones) included. */
export interface StoredWorkoutForImport {
  id: string;
  localDate: string;
  startedAt: string;
  minutes: number;
  inputMethod: WorkoutInputMethod;
  importPlatform: HealthPlatform | null;
  externalId: string | null;
  deleted: boolean;
}

/**
 * What the store reads for one request: the check-ins of its sleep days; the weight log of its weight
 * days and the latest entry before the first one, whatever its age; the workouts of its days (the day
 * before and after too) and every row with one of its store ids, whatever its day.
 */
export interface HealthImportState {
  checkins: readonly StoredCheckinForImport[];
  weights: readonly StoredWeightForImport[];
  workouts: readonly StoredWorkoutForImport[];
  /** The reference of a weight with no entry before it (D17). */
  profileWeightKg: number;
  /** The profile has the numbers-hidden mode (`ed_soft_stop`): no imported weight is used (AC10). */
  weightsIgnored: boolean;
  /** A minor (`teen_limited`): every imported weight waits for a tap (D17). */
  holdAllWeights: boolean;
}

export interface HealthImportPlan {
  sleep: {
    /** A new check-in with only the sleep, dated by the end of the sleep: a check-in the user makes
     * that morning is later, so it wins a conflict (AC15 of spec 011). */
    insert: { localDate: string; minutes: number; recordedAt: string }[];
    /** An imported sleep replaced: only `sleep_minutes` changes. */
    update: { localDate: string; minutes: number }[];
    skipped: string[];
  };
  weights: {
    /** Written as imported, dated by the reading. */
    upsert: { localDate: string; weightKg: number; recordedAt: string }[];
    skipped: string[];
    held: HealthHeldWeight[];
  };
  workouts: {
    insert: HealthWorkout[];
    skipped: string[];
    /** Copies the store deleted and the user never edited: deleted with a tombstone (AC16). */
    delete: { id: string; externalId: string }[];
  };
  weightsIgnored: boolean;
}

const byDate = <T extends { localDate: string }>(a: T, b: T) =>
  a.localDate.localeCompare(b.localDate);

function planSleep(
  request: HealthImportRequest,
  state: HealthImportState,
): HealthImportPlan['sleep'] {
  const plan: HealthImportPlan['sleep'] = { insert: [], update: [], skipped: [] };
  const checkins = new Map(state.checkins.map((c) => [c.localDate, c]));
  for (const day of [...request.sleep].sort(byDate)) {
    const stored = checkins.get(day.localDate);
    if (!stored) {
      plan.insert.push({ localDate: day.localDate, minutes: day.minutes, recordedAt: day.endedAt });
    } else if (
      !stored.deleted &&
      stored.source === 'health_import' &&
      stored.sleepMinutes !== day.minutes
    ) {
      plan.update.push({ localDate: day.localDate, minutes: day.minutes });
    } else {
      plan.skipped.push(day.localDate);
    }
  }
  return plan;
}

/**
 * What an imported weight is compared with (D17): the latest weight before its day, whatever its age,
 * or the profile weight. A held weight never becomes one, so a shared scale cannot take over.
 */
function referenceWeight(
  localDate: string,
  log: ReadonlyMap<string, StoredWeightForImport>,
  profileWeightKg: number,
): number {
  let latest: StoredWeightForImport | null = null;
  for (const entry of log.values()) {
    if (entry.localDate < localDate && (!latest || entry.localDate > latest.localDate))
      latest = entry;
  }
  return latest?.weightKg ?? profileWeightKg;
}

function planWeights(
  request: HealthImportRequest,
  state: HealthImportState,
): HealthImportPlan['weights'] {
  const plan: HealthImportPlan['weights'] = { upsert: [], skipped: [], held: [] };
  const days = [...request.weights].sort(byDate);
  if (state.weightsIgnored) {
    plan.skipped.push(...days.map((d) => d.localDate));
    return plan;
  }
  const log = new Map(state.weights.map((w) => [w.localDate, w]));
  for (const day of days) {
    const stored = log.get(day.localDate);
    if (stored && (stored.source === 'manual' || stored.weightKg === day.weightKg)) {
      plan.skipped.push(day.localDate);
      continue;
    }
    const previousKg = referenceWeight(day.localDate, log, state.profileWeightKg);
    const away = Math.abs(day.weightKg - previousKg) / previousKg > WEIGHT_CONFIRM_RATIO;
    if (state.holdAllWeights || away) {
      plan.held.push({ ...day, previousKg });
      continue;
    }
    plan.upsert.push({
      localDate: day.localDate,
      weightKg: day.weightKg,
      recordedAt: day.measuredAt,
    });
    log.set(day.localDate, {
      localDate: day.localDate,
      weightKg: day.weightKg,
      source: 'health_import',
    });
  }
  return plan;
}

function planWorkouts(
  request: HealthImportRequest,
  state: HealthImportState,
): HealthImportPlan['workouts'] {
  const plan: HealthImportPlan['workouts'] = { insert: [], skipped: [], delete: [] };
  const sameStore = state.workouts.filter(
    (w) => w.externalId !== null && w.importPlatform === request.platform,
  );
  const known = new Set(sameStore.map((w) => w.externalId));

  // What an import must not repeat: every live workout, and the imported ones the user deleted.
  const taken: { localDate: string; startedAt: string; minutes: number; live: boolean }[] =
    state.workouts
      .filter((w) => !w.deleted || w.externalId !== null)
      .map((w) => ({ ...w, live: !w.deleted }));

  const ordered = [...request.workouts].sort(
    (a, b) =>
      Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.externalId.localeCompare(b.externalId),
  );
  for (const workout of ordered) {
    const liveThatDay = taken.filter((w) => w.live && w.localDate === workout.localDate).length;
    if (
      known.has(workout.externalId) ||
      taken.some((w) => workoutsOverlap(workout, w)) ||
      liveThatDay >= HEALTH_IMPORT_LIMITS.workoutsPerDayMax
    ) {
      plan.skipped.push(workout.externalId);
      continue;
    }
    plan.insert.push(workout);
    known.add(workout.externalId);
    taken.push({ ...workout, live: true });
  }

  const deleted = new Set(request.deletedWorkoutIds);
  for (const row of sameStore) {
    if (deleted.has(row.externalId!) && !row.deleted && row.inputMethod === 'health_import') {
      plan.delete.push({ id: row.id, externalId: row.externalId! });
    }
  }
  return plan;
}

/** What one sync writes, skips and holds. The same request on the state it left writes nothing. */
export function planHealthImport(
  request: HealthImportRequest,
  state: HealthImportState,
): HealthImportPlan {
  return {
    sleep: planSleep(request, state),
    weights: planWeights(request, state),
    workouts: planWorkouts(request, state),
    weightsIgnored: state.weightsIgnored,
  };
}

/**
 * The state after a plan is written, as the store does it (`idOf` gives the new workouts their id).
 * The mock backend and the tests use it to check that a second sync writes nothing (AC17).
 */
export function applyHealthImportPlan(
  state: HealthImportState,
  plan: HealthImportPlan,
  platform: HealthPlatform,
  idOf: (workout: HealthWorkout) => string,
): HealthImportState {
  const checkins = new Map(state.checkins.map((c) => [c.localDate, c]));
  for (const day of plan.sleep.insert) {
    checkins.set(day.localDate, {
      localDate: day.localDate,
      sleepMinutes: day.minutes,
      stress: null,
      workShift: null,
      source: 'health_import',
      recordedAt: day.recordedAt,
      deleted: false,
    });
  }
  for (const day of plan.sleep.update) {
    const stored = checkins.get(day.localDate)!;
    checkins.set(day.localDate, { ...stored, sleepMinutes: day.minutes });
  }
  const weights = new Map(state.weights.map((w) => [w.localDate, w]));
  for (const day of plan.weights.upsert) {
    weights.set(day.localDate, {
      localDate: day.localDate,
      weightKg: day.weightKg,
      source: 'health_import',
    });
  }
  const gone = new Set(plan.workouts.delete.map((d) => d.id));
  return {
    ...state,
    checkins: [...checkins.values()],
    weights: [...weights.values()],
    workouts: [
      ...state.workouts.map((w) => (gone.has(w.id) ? { ...w, deleted: true } : w)),
      ...plan.workouts.insert.map((w) => ({
        id: idOf(w),
        localDate: w.localDate,
        startedAt: w.startedAt,
        minutes: w.minutes,
        inputMethod: 'health_import' as const,
        importPlatform: platform,
        externalId: w.externalId,
        deleted: false,
      })),
    ],
  };
}

/** The answer of `POST /me/health/import`. */
export function healthImportResponse(
  plan: HealthImportPlan,
  targetsChange: TargetsChange | null,
): HealthImportResponse {
  return {
    sleep: {
      written: [...plan.sleep.insert, ...plan.sleep.update].map((d) => d.localDate).sort(),
      skipped: plan.sleep.skipped,
    },
    weights: {
      written: plan.weights.upsert.map((d) => d.localDate),
      skipped: plan.weights.skipped,
      held: plan.weights.held,
    },
    workouts: {
      written: plan.workouts.insert.map((w) => w.externalId),
      skipped: plan.workouts.skipped,
      deleted: plan.workouts.delete.map((d) => d.externalId),
    },
    metrics: { days: [], workouts: [] },
    weightsIgnored: plan.weightsIgnored,
    targetsChange,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Request-level checks that need the server clock (AC17): a plausible `today`, every day in the last
 * 31 days and not in the future, and a device clock at most one day ahead. Returns the field errors.
 */
export function checkHealthImport(
  request: Pick<HealthImportRequest, 'today' | 'recordedAt' | 'sleep' | 'weights' | 'workouts'>,
  now: Date,
): Record<string, string> | null {
  const invalid = checkClientDates({ today: request.today }, now);
  if (invalid) return invalid;
  if (Date.parse(request.recordedAt) > now.getTime() + DAY_MS) return { recordedAt: 'in_future' };
  const oldest = addDays(request.today, -HEALTH_IMPORT_LIMITS.daysBackMax);
  const lists = { sleep: request.sleep, weights: request.weights, workouts: request.workouts };
  for (const [path, list] of Object.entries(lists)) {
    for (const [index, item] of list.entries()) {
      const error =
        item.localDate > request.today
          ? 'in_future'
          : daysBetween(oldest, item.localDate) < 0
            ? 'too_old'
            : null;
      if (error) return { [`${path}.${index}.localDate`]: error };
    }
  }
  return null;
}

/**
 * "Borrar los datos importados" on one check-in (AC6, D7): an imported sleep is cleared; a check-in
 * left with nothing is deleted for good (no tombstone, so connecting again reads the day again).
 */
export function clearImportedSleep(
  checkin: Pick<StoredCheckinForImport, 'source' | 'stress' | 'workShift'>,
): 'keep' | 'delete' | { sleepMinutes: null; source: 'manual' } {
  if (checkin.source !== 'health_import') return 'keep';
  if (checkin.stress === null && checkin.workShift === null) return 'delete';
  return { sleepMinutes: null, source: 'manual' };
}
