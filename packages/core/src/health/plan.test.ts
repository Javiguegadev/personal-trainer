import type { HealthImportRequest, HealthWorkout } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyHealthImportPlan,
  checkHealthImport,
  clearImportedSleep,
  healthImportResponse,
  planHealthImport,
  type HealthImportState,
  type StoredCheckinForImport,
  type StoredWorkoutForImport,
} from './plan';

const TODAY = '2026-12-16';
const RECORDED = '2026-12-16T08:00:00.000Z';

const request = (overrides: Partial<HealthImportRequest> = {}): HealthImportRequest => ({
  platform: 'apple_health',
  sleep: [],
  weights: [],
  workouts: [],
  deletedWorkoutIds: [],
  recordedAt: RECORDED,
  today: TODAY,
  ...overrides,
});

const empty: HealthImportState = {
  checkins: [],
  weights: [],
  workouts: [],
  days: [],
  metrics: [],
  profileWeightKg: 70,
  weightsIgnored: false,
  holdAllWeights: false,
};

const sleepDay = (localDate: string, minutes: number) => ({
  localDate,
  minutes,
  endedAt: `${localDate}T06:00:00.000Z`,
});

const checkin = (overrides: Partial<StoredCheckinForImport>): StoredCheckinForImport => ({
  localDate: TODAY,
  sleepMinutes: 390,
  stress: null,
  workShift: null,
  source: 'manual',
  recordedAt: '2026-12-16T07:30:00.000Z',
  deleted: false,
  ...overrides,
});

const run = (overrides: Partial<HealthWorkout> = {}): HealthWorkout => ({
  externalId: 'hk-run',
  localDate: '2026-12-15',
  startedAt: '2026-12-15T17:00:00.000Z',
  minutes: 45,
  kind: 'cardio',
  activity: 'running',
  name: null,
  originName: 'Garmin Connect',
  ...overrides,
});

const stored = (overrides: Partial<StoredWorkoutForImport>): StoredWorkoutForImport => ({
  id: 'w-1',
  localDate: '2026-12-15',
  startedAt: '2026-12-15T17:00:00.000Z',
  minutes: 45,
  inputMethod: 'activity',
  importPlatform: null,
  externalId: null,
  deleted: false,
  ...overrides,
});

describe('planHealthImport: sleep (spec 027 AC8)', () => {
  it('creates the check-in of a day without one, dated by the end of the sleep', () => {
    const plan = planHealthImport(request({ sleep: [sleepDay(TODAY, 402)] }), empty);
    expect(plan.sleep.insert).toEqual([
      { localDate: TODAY, minutes: 402, recordedAt: `${TODAY}T06:00:00.000Z` },
    ]);
    expect(plan.sleep.update).toEqual([]);
  });

  it('replaces an imported sleep, and only the sleep', () => {
    const state = {
      ...empty,
      checkins: [checkin({ sleepMinutes: 380, source: 'health_import', stress: 'high' })],
    };
    const plan = planHealthImport(request({ sleep: [sleepDay(TODAY, 402)] }), state);
    expect(plan.sleep.update).toEqual([{ localDate: TODAY, minutes: 402 }]);
    expect(plan.sleep.insert).toEqual([]);
  });

  it('never replaces a sleep the user chose, nor writes a deleted check-in', () => {
    const typed = { ...empty, checkins: [checkin({ source: 'manual' })] };
    const deleted = { ...empty, checkins: [checkin({ deleted: true, sleepMinutes: null })] };
    const body = request({ sleep: [sleepDay(TODAY, 402)] });
    for (const state of [typed, deleted]) {
      const plan = planHealthImport(body, state);
      expect(plan.sleep).toEqual({ insert: [], update: [], skipped: [TODAY] });
    }
  });

  it('skips an imported sleep that did not change', () => {
    const state = { ...empty, checkins: [checkin({ sleepMinutes: 402, source: 'health_import' })] };
    const plan = planHealthImport(request({ sleep: [sleepDay(TODAY, 402)] }), state);
    expect(plan.sleep.skipped).toEqual([TODAY]);
  });
});

describe('planHealthImport: weight (spec 027 AC10, AC11)', () => {
  const weight = (localDate: string, weightKg: number) => ({
    localDate,
    weightKg,
    measuredAt: `${localDate}T06:30:00.000Z`,
  });

  it('writes a day without a weight, dated by the reading', () => {
    const plan = planHealthImport(request({ weights: [weight(TODAY, 70.4)] }), empty);
    expect(plan.weights.upsert).toEqual([
      { localDate: TODAY, weightKg: 70.4, recordedAt: `${TODAY}T06:30:00.000Z` },
    ]);
  });

  it('never replaces a typed weight; replaces an imported one that changed', () => {
    const typed = {
      ...empty,
      weights: [{ localDate: TODAY, weightKg: 70, source: 'manual' as const }],
    };
    expect(planHealthImport(request({ weights: [weight(TODAY, 70.4)] }), typed).weights).toEqual({
      upsert: [],
      skipped: [TODAY],
      held: [],
    });
    const imported = {
      ...empty,
      weights: [{ localDate: TODAY, weightKg: 70, source: 'health_import' as const }],
    };
    const plan = planHealthImport(request({ weights: [weight(TODAY, 70.4)] }), imported);
    expect(plan.weights.upsert.map((w) => w.weightKg)).toEqual([70.4]);
    const same = planHealthImport(request({ weights: [weight(TODAY, 70)] }), imported);
    expect(same.weights.skipped).toEqual([TODAY]);
  });

  it('holds a weight more than 3 % away from the latest weight before it, whatever its age (D17)', () => {
    const state = {
      ...empty,
      profileWeightKg: 90,
      weights: [{ localDate: '2026-10-01', weightKg: 70, source: 'manual' as const }],
    };
    const plan = planHealthImport(request({ weights: [weight(TODAY, 72.2)] }), state);
    expect(plan.weights.upsert).toEqual([]);
    expect(plan.weights.held).toEqual([{ ...weight(TODAY, 72.2), previousKg: 70 }]);
    const close = planHealthImport(request({ weights: [weight(TODAY, 72.1)] }), state);
    expect(close.weights.upsert.map((w) => w.weightKg)).toEqual([72.1]);
  });

  it('with no weight before it, compares with the profile weight', () => {
    const state = { ...empty, profileWeightKg: 82 };
    const plan = planHealthImport(request({ weights: [weight(TODAY, 58)] }), state);
    expect(plan.weights.held).toEqual([{ ...weight(TODAY, 58), previousKg: 82 }]);
  });

  it('a shared scale never takes over: held days do not become the reference (D17)', () => {
    const state = { ...empty, profileWeightKg: 82 };
    const days = [
      weight('2026-12-01', 82),
      ...Array.from({ length: 14 }, (_, i) =>
        weight(`2026-12-${String(i + 2).padStart(2, '0')}`, 58),
      ),
    ];
    const plan = planHealthImport(request({ weights: days }), state);
    expect(plan.weights.upsert.map((w) => w.localDate)).toEqual(['2026-12-01']);
    expect(plan.weights.held).toHaveLength(14);
    expect(new Set(plan.weights.held.map((h) => h.previousKg))).toEqual(new Set([82]));
  });

  it('holds every imported weight of a minor for a tap (D17)', () => {
    const state = { ...empty, holdAllWeights: true };
    const plan = planHealthImport(request({ weights: [weight(TODAY, 70.2)] }), state);
    expect(plan.weights.upsert).toEqual([]);
    expect(plan.weights.held).toEqual([{ ...weight(TODAY, 70.2), previousKg: 70 }]);
  });

  it('compares each day with the import’s own earlier days, oldest first', () => {
    const days = [weight('2026-12-12', 70), weight('2026-12-14', 75), weight('2026-12-13', 70.5)];
    const plan = planHealthImport(request({ weights: days }), empty);
    expect(plan.weights.upsert.map((w) => w.localDate)).toEqual(['2026-12-12', '2026-12-13']);
    expect(plan.weights.held).toEqual([{ ...weight('2026-12-14', 75), previousKg: 70.5 }]);
  });

  it('uses no imported weight with the numbers-hidden mode', () => {
    const state = { ...empty, weightsIgnored: true };
    const plan = planHealthImport(request({ weights: [weight(TODAY, 70)] }), state);
    expect(plan.weightsIgnored).toBe(true);
    expect(plan.weights).toEqual({ upsert: [], skipped: [TODAY], held: [] });
  });
});

describe('planHealthImport: workouts (spec 027 AC14, AC16)', () => {
  it('imports a new workout', () => {
    const plan = planHealthImport(request({ workouts: [run()] }), empty);
    expect(plan.workouts.insert).toEqual([run()]);
  });

  it('never imports a store id twice, even after the user deleted it', () => {
    for (const row of [
      stored({
        importPlatform: 'apple_health',
        externalId: 'hk-run',
        inputMethod: 'health_import',
      }),
      stored({
        importPlatform: 'apple_health',
        externalId: 'hk-run',
        inputMethod: 'health_import',
        deleted: true,
        localDate: '2026-11-01',
        startedAt: '2026-11-01T17:00:00.000Z',
      }),
    ]) {
      const plan = planHealthImport(request({ workouts: [run()] }), { ...empty, workouts: [row] });
      expect(plan.workouts).toEqual({ insert: [], skipped: ['hk-run'], delete: [] });
    }
  });

  it('skips a workout that overlaps by half one the user logged in the app', () => {
    const logged = stored({ inputMethod: 'activity', startedAt: '2026-12-15T17:20:00.000Z' });
    const plan = planHealthImport(request({ workouts: [run()] }), { ...empty, workouts: [logged] });
    expect(plan.workouts.skipped).toEqual(['hk-run']);
    const gym = stored({ inputMethod: 'live', startedAt: '2026-12-15T16:50:00.000Z', minutes: 70 });
    const overGym = planHealthImport(request({ workouts: [run()] }), { ...empty, workouts: [gym] });
    expect(overGym.workouts.skipped).toEqual(['hk-run']);
  });

  it('imports over a workout the user deleted, which is no longer logged', () => {
    const deleted = stored({ inputMethod: 'activity', deleted: true });
    const plan = planHealthImport(request({ workouts: [run()] }), {
      ...empty,
      workouts: [deleted],
    });
    expect(plan.workouts.insert).toEqual([run()]);
  });

  it('keeps only the copy that reached the app first when two apps recorded one workout', () => {
    const garmin = stored({
      id: 'w-garmin',
      importPlatform: 'apple_health',
      externalId: 'hk-garmin',
      inputMethod: 'health_import',
    });
    const strava = run({ externalId: 'hk-strava', startedAt: '2026-12-15T17:02:00.000Z' });
    const plan = planHealthImport(request({ workouts: [strava] }), {
      ...empty,
      workouts: [garmin],
    });
    expect(plan.workouts.skipped).toEqual(['hk-strava']);

    const both = planHealthImport(
      request({ workouts: [strava, run({ externalId: 'hk-garmin' })] }),
      empty,
    );
    expect(both.workouts.insert.map((w) => w.externalId)).toEqual(['hk-garmin']);
    expect(both.workouts.skipped).toEqual(['hk-strava']);
  });

  it('stops at 6 workouts a day, so the user always has room for their own (D21)', () => {
    const day = Array.from({ length: 6 }, (_, i) =>
      stored({
        id: `w-${i}`,
        inputMethod: 'manual',
        startedAt: `2026-12-15T0${Math.floor(i / 2)}:${i % 2 ? '30' : '00'}:00.000Z`,
        minutes: 20,
      }),
    );
    const plan = planHealthImport(request({ workouts: [run()] }), { ...empty, workouts: day });
    expect(plan.workouts.skipped).toEqual(['hk-run']);
  });

  it('deletes the copy of a workout deleted in the store only if the user never edited it', () => {
    const untouched = stored({
      id: 'w-a',
      importPlatform: 'apple_health',
      externalId: 'hk-a',
      inputMethod: 'health_import',
    });
    const edited = stored({
      id: 'w-b',
      importPlatform: 'apple_health',
      externalId: 'hk-b',
      inputMethod: 'activity',
    });
    const otherStore = stored({
      id: 'w-c',
      importPlatform: 'health_connect',
      externalId: 'hk-c',
      inputMethod: 'health_import',
    });
    const plan = planHealthImport(
      request({ deletedWorkoutIds: ['hk-a', 'hk-b', 'hk-c', 'hk-unknown'] }),
      { ...empty, workouts: [untouched, edited, otherStore] },
    );
    expect(plan.workouts.delete).toEqual([{ id: 'w-a', externalId: 'hk-a' }]);
  });
});

describe('planHealthImport: the same request twice (spec 027 AC17)', () => {
  it('writes nothing the second time', () => {
    const body = request({
      sleep: [sleepDay(TODAY, 402)],
      weights: [{ localDate: TODAY, weightKg: 70.4, measuredAt: `${TODAY}T06:30:00.000Z` }],
      workouts: [run()],
    });
    const first = planHealthImport(body, empty);
    const after = applyHealthImportPlan(empty, first, body.platform, (w) => `id-${w.externalId}`);
    const second = planHealthImport(body, after);
    expect(second.sleep.insert).toEqual([]);
    expect(second.sleep.update).toEqual([]);
    expect(second.weights.upsert).toEqual([]);
    expect(second.workouts.insert).toEqual([]);
  });
});

describe('healthImportResponse', () => {
  it('lists what was written, skipped and held', () => {
    const body = request({
      sleep: [sleepDay(TODAY, 402)],
      workouts: [run()],
      deletedWorkoutIds: ['hk-old'],
    });
    const state = {
      ...empty,
      workouts: [
        stored({
          id: 'w-old',
          importPlatform: 'apple_health',
          externalId: 'hk-old',
          inputMethod: 'health_import',
          startedAt: '2026-12-10T10:00:00.000Z',
          localDate: '2026-12-10',
        }),
      ],
    };
    const response = healthImportResponse(planHealthImport(body, state), null);
    expect(response).toEqual({
      sleep: { written: [TODAY], skipped: [] },
      weights: { written: [], skipped: [], held: [] },
      workouts: { written: ['hk-run'], skipped: [], deleted: ['hk-old'] },
      metrics: { days: [], workouts: [] },
      weightsIgnored: false,
      targetsChange: null,
    });
  });
});

describe('checkHealthImport (spec 027 AC17)', () => {
  const NOW = new Date('2026-12-16T08:00:00.000Z');

  it('accepts days of the last 31 days', () => {
    const body = request({ sleep: [sleepDay(TODAY, 400), sleepDay('2026-11-15', 400)] });
    expect(checkHealthImport(body, NOW)).toBeNull();
  });

  it('refuses a future day, a day too far back, an implausible today and a clock far ahead', () => {
    expect(checkHealthImport(request({ sleep: [sleepDay('2026-12-17', 400)] }), NOW)).toEqual({
      'sleep.0.localDate': 'in_future',
    });
    expect(
      checkHealthImport(
        request({
          weights: [{ localDate: '2026-11-14', weightKg: 70, measuredAt: '2026-11-14T07:00:00Z' }],
        }),
        NOW,
      ),
    ).toEqual({ 'weights.0.localDate': 'too_old' });
    expect(checkHealthImport(request({ today: '2026-12-20' }), NOW)).toEqual({
      today: 'implausible',
    });
    expect(checkHealthImport(request({ recordedAt: '2026-12-17T09:00:00.000Z' }), NOW)).toEqual({
      recordedAt: 'in_future',
    });
    expect(
      checkHealthImport(request({ workouts: [run({ localDate: '2026-12-17' })] }), NOW),
    ).toEqual({ 'workouts.0.localDate': 'in_future' });
  });
});

describe('clearImportedSleep (spec 027 AC6)', () => {
  it('deletes a check-in left with nothing, and keeps the user’s answers otherwise', () => {
    expect(clearImportedSleep(checkin({ source: 'health_import' }))).toBe('delete');
    expect(clearImportedSleep(checkin({ source: 'health_import', stress: 'high' }))).toEqual({
      sleepMinutes: null,
      source: 'manual',
    });
    expect(clearImportedSleep(checkin({ source: 'manual' }))).toBe('keep');
  });
});

describe('nights, heart values and workout metrics (spec 040)', () => {
  const YESTERDAY = '2026-12-15';
  const night = {
    startedAt: '2026-12-15T22:00:00.000Z',
    endedAt: '2026-12-16T06:00:00.000Z',
    phases: { lightMinutes: 250, deepMinutes: 60, remMinutes: 90, awakeMinutes: 10, awakenings: 1 },
  };
  const withNight = { ...sleepDay(TODAY, 400), night };
  const heartDay = { localDate: TODAY, restingHr: 52, hrv: { ms: 48, method: 'sdnn' as const } };
  const metrics = {
    distanceM: 8000,
    avgHr: 145,
    maxHr: 172,
    zones: { seconds: [0, 300, 1200, 900, 60], estimatedMaxHr: 180 },
  };
  const measured = (overrides: Partial<HealthWorkout> = {}) => run({ metrics, ...overrides });
  const logged = (overrides: Partial<StoredWorkoutForImport> = {}): StoredWorkoutForImport => ({
    id: 'gym',
    localDate: YESTERDAY,
    startedAt: '2026-12-15T17:05:00.000Z',
    minutes: 60,
    inputMethod: 'manual',
    importPlatform: null,
    externalId: null,
    deleted: false,
    ...overrides,
  });
  const imported = (overrides: Partial<StoredWorkoutForImport> = {}) =>
    logged({
      id: 'copy',
      startedAt: '2026-12-15T17:00:00.000Z',
      minutes: 45,
      inputMethod: 'health_import',
      importPlatform: 'apple_health',
      externalId: 'hk-run',
      ...overrides,
    });
  const held = (workoutId: string, externalId = 'hk-run') => ({
    ...metrics,
    workoutId,
    externalId,
    platform: 'apple_health' as const,
  });
  const idOf = (w: HealthWorkout) => `new-${w.externalId}`;
  /** The state a request leaves; the same request again must write nothing (AC20). */
  const settle = (body: HealthImportRequest, state: HealthImportState) => {
    const next = applyHealthImportPlan(state, planHealthImport(body, state), 'apple_health', idOf);
    const again = planHealthImport(body, next);
    expect(again.days).toEqual([]);
    expect(again.metrics).toEqual({ delete: [], set: [] });
    return next;
  };

  it('stores the night and the heart values of a day, once', () => {
    const body = request({ sleep: [withNight], heartDays: [heartDay] });
    const next = settle(body, empty);
    expect(next.days).toEqual([{ ...heartDay, platform: 'apple_health', night }]);
    expect(healthImportResponse(planHealthImport(body, empty), null).metrics.days).toEqual([TODAY]);
  });

  it('keeps the total the user typed and stores the night beside it (AC7)', () => {
    const typed = { ...empty, checkins: [checkin({ sleepMinutes: 420 })] };
    const next = settle(request({ sleep: [withNight] }), typed);
    expect(next.checkins[0]!.sleepMinutes).toBe(420);
    expect(next.days[0]!.night).toEqual(night);
  });

  it('writes nothing on a day whose check-in was deleted (AC7)', () => {
    const state = { ...empty, checkins: [checkin({ deleted: true })] };
    expect(
      planHealthImport(request({ sleep: [withNight], heartDays: [heartDay] }), state).days,
    ).toEqual([]);
  });

  it('keeps a stored value the sync does not bring, but not one of another platform', () => {
    const day = { ...heartDay, platform: 'apple_health' as const, night };
    const body = request({ heartDays: [{ ...heartDay, restingHr: 50, hrv: null }] });
    expect(planHealthImport(body, { ...empty, days: [day] }).days).toEqual([
      { ...day, restingHr: 50 },
    ]);
    const other = { ...day, platform: 'health_connect' as const, night: null };
    expect(planHealthImport(body, { ...empty, days: [other] }).days).toEqual([
      { ...day, restingHr: 50, night: null, hrv: null },
    ]);
    // Nor does it replace the night the other store gave.
    expect(planHealthImport(body, { ...empty, days: [{ ...other, night }] }).days).toEqual([]);
  });

  it('forgets the variability of a night that is no longer the day’s main sleep', () => {
    const day = { ...heartDay, platform: 'apple_health' as const, night };
    const later = {
      ...night,
      startedAt: '2026-12-16T12:00:00.000Z',
      endedAt: '2026-12-16T18:00:00.000Z',
    };
    const body = request({ sleep: [{ ...withNight, night: later }] });
    expect(planHealthImport(body, { ...empty, days: [day] }).days).toEqual([
      { ...day, night: later, hrv: null },
    ]);
  });

  it('gives a new import its values', () => {
    const next = settle(request({ workouts: [measured()] }), empty);
    expect(next.metrics).toEqual([held('new-hk-run')]);
  });

  it('adds them to a workout imported before, also one the user edited (AC12)', () => {
    for (const inputMethod of ['health_import', 'activity'] as const) {
      const state = { ...empty, workouts: [imported({ inputMethod })] };
      const next = settle(request({ workouts: [measured()] }), state);
      expect(next.workouts).toEqual(state.workouts);
      expect(next.metrics).toEqual([held('copy')]);
    }
  });

  it('adds them to a session logged in the app, which is not imported again (AC13)', () => {
    const state = { ...empty, workouts: [logged()] };
    const next = settle(request({ workouts: [measured()] }), state);
    expect(next.workouts).toEqual([logged()]);
    expect(next.metrics).toEqual([held('gym')]);
  });

  it('gives nothing to a workout the user deleted', () => {
    const state = { ...empty, workouts: [imported({ deleted: true })] };
    expect(planHealthImport(request({ workouts: [measured()] }), state).metrics.set).toEqual([]);
  });

  it('takes the values of its own store workout before those of a copy from another app', () => {
    const strava = measured({ externalId: 'strava', metrics: { ...metrics, avgHr: 139 } });
    const both = settle(request({ workouts: [strava, measured()] }), empty);
    expect(both.metrics).toHaveLength(1);
    // The first one reached the app: the copy only fills one that has none.
    const bare = settle(request({ workouts: [run(), strava] }), empty);
    expect(bare.metrics).toEqual([{ ...held('new-hk-run', 'strava'), avgHr: 139 }]);
    const later = settle(request({ workouts: [measured(), strava] }), bare);
    expect(later.metrics).toEqual([held('new-hk-run')]);
  });

  it('keeps the stored heart rate when a read brings only the distance', () => {
    const state = { ...empty, workouts: [imported()], metrics: [held('copy')] };
    const only = { distanceM: 8100, avgHr: null, maxHr: null, zones: null };
    expect(settle(request({ workouts: [measured({ metrics: only })] }), state).metrics).toEqual([
      { ...held('copy'), distanceM: 8100 },
    ]);
  });

  it('gives a gym session the values of the strength workout, not of its warm-up', () => {
    const warmUp = measured({
      externalId: 'warm-up',
      startedAt: '2026-12-15T17:05:00.000Z',
      minutes: 10,
    });
    const strength = measured({
      externalId: 'strength',
      startedAt: '2026-12-15T17:15:00.000Z',
      minutes: 50,
    });
    const state = { ...empty, workouts: [logged()] };
    const next = settle(request({ workouts: [warmUp, strength] }), state);
    expect(next.metrics).toEqual([held('gym', 'strength')]);
    expect(planHealthImport(request({ workouts: [warmUp] }), state).metrics.set).toEqual([]);
  });

  it('keeps the stored zones while the heart rate is the same (pregnancy)', () => {
    const state = { ...empty, workouts: [imported()], metrics: [held('copy')] };
    const body = request({ workouts: [measured({ metrics: { ...metrics, zones: null } })] });
    expect(settle(body, state).metrics).toEqual([held('copy')]);
  });

  it('deletes them with the store workout, also when ours stays (AC14)', () => {
    const state = { ...empty, workouts: [logged()], metrics: [held('gym')] };
    const body = request({ deletedWorkoutIds: ['hk-run'] });
    const next = settle(body, state);
    expect(next.workouts).toEqual([logged()]);
    expect(next.metrics).toEqual([]);
    expect(healthImportResponse(planHealthImport(body, state), null).metrics.workouts).toEqual([
      'hk-run',
    ]);
  });

  it('refuses a heart day in the future', () => {
    const body = request({ heartDays: [{ ...heartDay, localDate: '2026-12-17' }] });
    expect(checkHealthImport(body, new Date(RECORDED))).toEqual({
      'heartDays.0.localDate': 'in_future',
    });
  });
});
