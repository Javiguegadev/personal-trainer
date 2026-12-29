import {
  HEALTH_IMPORT_LIMITS,
  type CheckinSource,
  type DailyCheckin,
  type HealthHeldWeight,
  type HealthImportRequest,
  type HealthImportResponse,
  type HealthMetricsDay,
  type HealthNight,
  type HealthPlatform,
  type HealthWorkout,
  type HealthWorkoutMetrics,
  type RecordSource,
  type TargetsChange,
  type WorkoutInputMethod,
} from '@pt/contracts';
import { addDays, daysBetween } from '../dates';
import { checkClientDates } from '../profile/evaluate';
import { WEIGHT_CONFIRM_RATIO } from '../weight/form';
import { emptyMetrics } from './heart';
import { overlapMinutes, workoutsOverlap } from './workouts';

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

/** The heart rate and distance of a workout, with the store's workout they came from (spec 040). */
export interface StoredWorkoutMetrics extends HealthWorkoutMetrics {
  workoutId: string;
  platform: HealthPlatform;
  externalId: string;
}

/**
 * What the store reads for one request: the check-ins of its sleep and heart days; the weight log of its weight
 * days and the latest entry before the first one, whatever its age; the workouts of its days (the day
 * before and after too) and every row with one of its store ids, whatever its day; the stored nights
 * and heart values of its days, and the metrics of those workouts and of its store ids (spec 040).
 */
export interface HealthImportState {
  checkins: readonly StoredCheckinForImport[];
  weights: readonly StoredWeightForImport[];
  workouts: readonly StoredWorkoutForImport[];
  days: readonly HealthMetricsDay[];
  metrics: readonly StoredWorkoutMetrics[];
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
  /** The nights and heart values that changed, whole (spec 040 AC7, AC8). */
  days: HealthMetricsDay[];
  metrics: {
    /** Rows removed first: their store workout is gone (AC14) or now belongs to another workout. */
    delete: { workoutId: string; externalId: string }[];
    /** Written whole, on a stored workout or on the one this plan inserts from `insertedFrom`. */
    set: (HealthWorkoutMetrics & { externalId: string } & (
        { workoutId: string; insertedFrom: null } | { workoutId: null; insertedFrom: string }
      ))[];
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

/**
 * The nights and heart values (spec 040): stored beside a sleep the user typed (AC7), never on a day
 * whose check-in was deleted. A value this sync does not bring keeps the stored one of the same store.
 */
function planDays(request: HealthImportRequest, state: HealthImportState): HealthMetricsDay[] {
  const nights = new Map(request.sleep.flatMap((d) => (d.night ? [[d.localDate, d.night]] : [])));
  const heart = new Map((request.heartDays ?? []).map((d) => [d.localDate, d]));
  const deleted = new Set(state.checkins.filter((c) => c.deleted).map((c) => c.localDate));
  const stored = new Map(state.days.map((d) => [d.localDate, d]));
  const plan: HealthMetricsDay[] = [];
  for (const localDate of [...new Set([...nights.keys(), ...heart.keys()])].sort()) {
    if (deleted.has(localDate)) continue;
    const before = stored.get(localDate);
    // Two phones: a day without a night never replaces the night of the other store.
    const otherStore = before !== undefined && before.platform !== request.platform;
    if (otherStore && before.night && !nights.has(localDate)) continue;
    const kept = before?.platform === request.platform ? before : undefined;
    const day: HealthMetricsDay = {
      localDate,
      platform: request.platform,
      night: nights.get(localDate) ?? kept?.night ?? null,
      restingHr: heart.get(localDate)?.restingHr ?? kept?.restingHr ?? null,
      hrv:
        heart.get(localDate)?.hrv ??
        (sameNight(kept?.night, nights.get(localDate)) ? (kept?.hrv ?? null) : null),
    };
    if (day.night === null && day.restingHr === null && day.hrv === null) continue;
    if (!before || !sameDay(before, day)) plan.push(day);
  }
  return plan;
}

/** The stored variability is of the stored night: another night of the day must not keep it. */
const sameNight = (stored: HealthNight | null | undefined, next: HealthNight | undefined) =>
  next === undefined ||
  (!!stored &&
    Date.parse(stored.startedAt) === Date.parse(next.startedAt) &&
    Date.parse(stored.endedAt) === Date.parse(next.endedAt));

function sameDay(a: HealthMetricsDay, b: HealthMetricsDay): boolean {
  const key = (d: HealthMetricsDay) =>
    JSON.stringify([
      d.platform,
      d.night && [
        Date.parse(d.night.startedAt),
        Date.parse(d.night.endedAt),
        d.night.phases && [
          d.night.phases.lightMinutes,
          d.night.phases.deepMinutes,
          d.night.phases.remMinutes,
          d.night.phases.awakeMinutes,
          d.night.phases.awakenings,
        ],
      ],
      d.restingHr,
      d.hrv && [d.hrv.method, Math.round(d.hrv.ms * 10)],
    ]);
  return key(a) === key(b);
}

const metricsKey = (m: HealthWorkoutMetrics) =>
  JSON.stringify([
    m.distanceM,
    m.avgHr,
    m.maxHr,
    m.zones && [m.zones.estimatedMaxHr, ...m.zones.seconds],
  ]);

/**
 * The new values over the stored ones of the same store workout; the zones go with their heart rate, so
 * they stay while it does (a pregnancy sends no zones, and the stored ones are only hidden).
 */
const mergeMetrics = (
  next: HealthWorkoutMetrics,
  stored: HealthWorkoutMetrics | undefined,
): HealthWorkoutMetrics => ({
  distanceM: next.distanceM ?? stored?.distanceM ?? null,
  ...(next.avgHr === null && stored
    ? { avgHr: stored.avgHr, maxHr: stored.maxHr, zones: stored.zones }
    : {
        avgHr: next.avgHr,
        maxHr: next.maxHr,
        zones:
          next.zones ??
          (stored?.avgHr === next.avgHr && stored.maxHr === next.maxHr ? stored.zones : null),
      }),
});

/**
 * The workout a store workout repeats and at least half fills: the values of a 10 min warm-up run are not
 * those of the gym session it opens.
 */
function mostRepeated<T extends { startedAt: string; minutes: number }>(
  workout: HealthWorkout,
  others: readonly T[],
): T | undefined {
  return others
    .filter((o) => overlapMinutes(workout, o) >= o.minutes / 2 && workoutsOverlap(workout, o))
    .sort((a, b) => overlapMinutes(workout, b) - overlapMinutes(workout, a))[0];
}

/**
 * Where the heart rate and distance of each store workout go (spec 040 AC12–AC14): to its own copy, the
 * user's after an edit too; or to the live workout it repeats, such as a gym session logged in the app.
 * Never to a workout the user deleted. One store workout per workout: its own first, then the one already
 * stored, then the one that covers most of it.
 */
function planMetrics(
  request: HealthImportRequest,
  state: HealthImportState,
  inserted: readonly HealthWorkout[],
  copiesDeleted: readonly { id: string }[],
): HealthImportPlan['metrics'] {
  const plan: HealthImportPlan['metrics'] = { delete: [], set: [] };
  const ofPlatform = state.metrics.filter((m) => m.platform === request.platform);
  const storedOf = new Map(ofPlatform.map((m) => [m.externalId, m]));
  const gone = new Set(copiesDeleted.map((d) => d.id));
  const live = state.workouts.filter((w) => !w.deleted && !gone.has(w.id));

  const removed = new Set<string>();
  const remove = (row: StoredWorkoutMetrics) => {
    if (removed.has(row.workoutId)) return;
    removed.add(row.workoutId);
    plan.delete.push({ workoutId: row.workoutId, externalId: row.externalId });
  };
  for (const id of new Set(request.deletedWorkoutIds)) {
    const row = storedOf.get(id);
    if (row) remove(row);
  }

  /** A workout that can take values: a stored one, or one this plan inserts, by its store id. */
  type Target = { id: string; insertedFrom: null } | { id: null; insertedFrom: string };
  const stored = (w: { id: string } | undefined): Target | undefined =>
    w && { id: w.id, insertedFrom: null };
  const isNew = (w: { externalId: string } | undefined): Target | undefined =>
    w && { id: null, insertedFrom: w.externalId };
  const keyOf = (t: Target) => (t.id !== null ? `id:${t.id}` : `new:${t.insertedFrom}`);

  const targets = request.workouts
    .filter((w) => w.metrics && !emptyMetrics(w.metrics))
    .map((workout) => {
      const { externalId } = workout;
      const created = isNew(inserted.find((w) => w.externalId === externalId));
      if (created) return { workout, own: true, target: created };
      const copy = state.workouts.find(
        (w) => w.externalId === externalId && w.importPlatform === request.platform,
      );
      if (copy) return { workout, own: true, target: stored(live.find((w) => w.id === copy.id)) };
      const repeated = mostRepeated(workout, live);
      const target = stored(repeated) ?? isNew(mostRepeated(workout, inserted));
      return { workout, own: false, target };
    })
    .sort((x, y) => Number(y.own) - Number(x.own) || y.workout.minutes - x.workout.minutes);

  /** The store workout each one takes its values from. */
  const takenBy = new Map(
    state.metrics
      .filter((row) => !removed.has(row.workoutId))
      .map((row) => [`id:${row.workoutId}`, row]),
  );
  const settled = new Set<string>();
  for (const { workout, own, target } of targets) {
    if (!target) continue;
    const { externalId } = workout;
    const key = keyOf(target);
    const holder = takenBy.get(key);
    const byAnother =
      holder !== undefined &&
      (holder.externalId !== externalId || holder.platform !== request.platform);
    if (settled.has(key) || (byAnother && !own)) continue;
    settled.add(key);
    if (byAnother) remove(holder);

    const before = storedOf.get(externalId);
    const stays = before !== undefined && before.workoutId === target.id;
    // The user moved their session: the values leave the one that held them.
    if (before && !stays) remove(before);
    const metrics = mergeMetrics(workout.metrics!, before);
    if (stays && !removed.has(before.workoutId) && metricsKey(before) === metricsKey(metrics))
      continue;
    plan.set.push(
      target.id !== null
        ? { ...metrics, externalId, workoutId: target.id, insertedFrom: null }
        : { ...metrics, externalId, workoutId: null, insertedFrom: target.insertedFrom },
    );
  }
  return plan;
}

/** What one sync writes, skips and holds. The same request on the state it left writes nothing. */
export function planHealthImport(
  request: HealthImportRequest,
  state: HealthImportState,
): HealthImportPlan {
  const workouts = planWorkouts(request, state);
  return {
    sleep: planSleep(request, state),
    weights: planWeights(request, state),
    workouts,
    days: planDays(request, state),
    metrics: planMetrics(request, state, workouts.insert, workouts.delete),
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
  const days = new Map(state.days.map((d) => [d.localDate, d]));
  for (const day of plan.days) days.set(day.localDate, day);
  const metrics = new Map(state.metrics.map((m) => [m.workoutId, m]));
  for (const { workoutId } of plan.metrics.delete) metrics.delete(workoutId);
  for (const { workoutId, insertedFrom, ...values } of plan.metrics.set) {
    const created = plan.workouts.insert.find((w) => w.externalId === insertedFrom);
    const id = workoutId ?? idOf(created!);
    metrics.set(id, { ...values, workoutId: id, platform });
  }
  return {
    ...state,
    checkins: [...checkins.values()],
    weights: [...weights.values()],
    days: [...days.values()],
    metrics: [...metrics.values()],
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
    metrics: {
      days: plan.days.map((d) => d.localDate),
      workouts: [
        ...new Set([...plan.metrics.set, ...plan.metrics.delete].map((m) => m.externalId)),
      ],
    },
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
  request: Pick<
    HealthImportRequest,
    'today' | 'recordedAt' | 'sleep' | 'weights' | 'workouts' | 'heartDays'
  >,
  now: Date,
): Record<string, string> | null {
  const invalid = checkClientDates({ today: request.today }, now);
  if (invalid) return invalid;
  if (Date.parse(request.recordedAt) > now.getTime() + DAY_MS) return { recordedAt: 'in_future' };
  const oldest = addDays(request.today, -HEALTH_IMPORT_LIMITS.daysBackMax);
  const lists = {
    sleep: request.sleep,
    weights: request.weights,
    workouts: request.workouts,
    heartDays: request.heartDays ?? [],
  };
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
