import type { HealthPlatform } from '@pt/contracts';
import type {
  HealthReading,
  HealthSleepSample,
  HealthWeightSample,
  RawHealthWorkout,
} from '@pt/core';
import {
  HEALTH_PERMISSIONS,
  permissionsFor,
  type HealthAvailability,
  type HealthChanges,
  type HealthPermission,
  type HealthReadTypes,
  type HealthStore,
} from './types';

/**
 * A scripted Apple Health or Health Connect for the web mock build (spec 027 AC19), as the fake
 * recognizer of spec 016: the E2E journeys set `__ptHealthFake` before the app starts (Playwright
 * `addInitScript`) and drive `__ptHealth` from the test. It exists only with the mock backend, which
 * only exists in development builds.
 */
export interface HealthFakeConfig {
  /** Default `apple_health`. */
  platform?: HealthPlatform;
  /** Default `available`. */
  availability?: HealthAvailability;
  /** Whether the permissions are granted when asked (default true). */
  permission?: boolean;
  /** Health Connect: permissions the user leaves out on the sheet (spec 040 AC3). */
  refused?: HealthPermission[];
}

export interface HealthFakeControl {
  /** Times the permission sheet was shown, and the types it asked for. */
  permissionRequests: HealthReadTypes[];
  /** Full and incremental reads, in order. */
  reads: ('full' | 'changes')[];
  revoked: boolean;
  settingsOpened: number;
  installOpened: number;
  addSleep: (sample: HealthSleepSample) => void;
  /** A night that was there before its permission: a full read finds it, no change reports it. */
  allowSleepLater: (sample: HealthSleepSample) => void;
  addWeight: (sample: HealthWeightSample) => void;
  /** With `metrics`, the distance and the heart rate of the workout (spec 040). */
  addWorkout: (workout: RawHealthWorkout) => void;
  addRestingHr: (reading: HealthReading) => void;
  addHrv: (reading: HealthReading) => void;
  deleteWorkout: (externalId: string) => void;
  /** Health Connect: the user takes a permission away in its settings, or all of them (AC5). */
  removePermission: (permission?: HealthPermission) => void;
  /** The next change read finds its anchor lost or its token expired (AC4). */
  expireAnchors: () => void;
  /** The next read fails, as a store that does not answer. */
  failNextRead: () => void;
}

interface FakeGlobals {
  __ptHealthFake?: HealthFakeConfig;
  __ptHealth?: HealthFakeControl;
}

const globals = globalThis as FakeGlobals;

type Change =
  | { seq: number; kind: 'sleep'; sample: HealthSleepSample }
  | { seq: number; kind: 'weight'; sample: HealthWeightSample }
  | { seq: number; kind: 'workout'; workout: RawHealthWorkout }
  | { seq: number; kind: 'heart'; reading: HealthReading }
  | { seq: number; kind: 'deleted'; externalId: string };

const overlaps = (start: string, end: string, range: { from: string; to: string }) =>
  start < range.to && end > range.from;

/** The fake when a test asked for it, otherwise null. */
export function fakeHealthStore(): HealthStore | null {
  const config = globals.__ptHealthFake;
  if (!config) return null;
  const sleep: HealthSleepSample[] = [];
  const weights: HealthWeightSample[] = [];
  const workouts = new Map<string, RawHealthWorkout>();
  const resting: HealthReading[] = [];
  const hrv: HealthReading[] = [];
  const log: Change[] = [];
  let seq = 0;
  let granted: HealthPermission[] = [];
  let expired = false;
  let failRead = false;

  const control: HealthFakeControl = {
    permissionRequests: [],
    reads: [],
    revoked: false,
    settingsOpened: 0,
    installOpened: 0,
    addSleep: (sample) => {
      sleep.push(sample);
      log.push({ seq: ++seq, kind: 'sleep', sample });
    },
    allowSleepLater: (sample) => {
      sleep.push(sample);
    },
    addWeight: (sample) => {
      weights.push(sample);
      log.push({ seq: ++seq, kind: 'weight', sample });
    },
    addWorkout: (workout) => {
      workouts.set(workout.externalId, workout);
      log.push({ seq: ++seq, kind: 'workout', workout });
    },
    addRestingHr: (reading) => {
      resting.push(reading);
      log.push({ seq: ++seq, kind: 'heart', reading });
    },
    addHrv: (reading) => {
      hrv.push(reading);
      log.push({ seq: ++seq, kind: 'heart', reading });
    },
    deleteWorkout: (externalId) => {
      workouts.delete(externalId);
      log.push({ seq: ++seq, kind: 'deleted', externalId });
    },
    removePermission: (permission) => {
      granted = permission ? granted.filter((p) => p !== permission) : [];
    },
    expireAnchors: () => {
      expired = true;
    },
    failNextRead: () => {
      failRead = true;
    },
  };
  globals.__ptHealth = control;

  const failIfAsked = () => {
    if (!failRead) return;
    failRead = false;
    throw new Error('The fake store did not answer');
  };

  return {
    platform: config.platform ?? 'apple_health',
    availability: () => Promise.resolve(config.availability ?? 'available'),
    requestPermissions: (types) => {
      control.permissionRequests.push(types);
      if (config.permission ?? true) {
        const given = permissionsFor(types).filter((p) => !config.refused?.includes(p));
        granted = HEALTH_PERMISSIONS.filter((p) => granted.includes(p) || given.includes(p));
      }
      control.revoked = false;
      return Promise.resolve(granted.length > 0 || config.platform !== 'health_connect');
    },
    granted: () => Promise.resolve(config.platform === 'health_connect' ? granted : null),
    startChanges: () => Promise.resolve({ seq: String(seq) }),
    changes: (anchors, types): Promise<HealthChanges | null> => {
      if (expired || anchors.seq === undefined) {
        expired = false;
        return Promise.resolve(null);
      }
      failIfAsked();
      control.reads.push('changes');
      const after = Number(anchors.seq);
      const touched: string[] = [];
      const deletedWorkoutIds: string[] = [];
      for (const change of log) {
        if (change.seq <= after) continue;
        if (change.kind === 'sleep') touched.push(change.sample.end);
        else if (change.kind === 'weight' && types.weight) touched.push(change.sample.measuredAt);
        else if (change.kind === 'heart' && types.heart) touched.push(change.reading.at);
        else if (change.kind === 'workout') touched.push(change.workout.startedAt);
        else if (change.kind === 'deleted') deletedWorkoutIds.push(change.externalId);
      }
      return Promise.resolve({ touched, deletedWorkoutIds, anchors: { seq: String(seq) } });
    },
    read: (range, types) => {
      failIfAsked();
      control.reads.push('full');
      // Health Connect gives no samples of a type not granted; HealthKit never says.
      const can = (permission: HealthPermission) =>
        config.platform !== 'health_connect' || granted.includes(permission);
      const inRange = (reading: HealthReading) =>
        reading.at >= range.from && reading.at <= range.to;
      return Promise.resolve({
        sleep: can('sleep') ? sleep.filter((s) => overlaps(s.start, s.end, range)) : [],
        weights: types.weight
          ? can('weight')
            ? weights.filter((w) => w.measuredAt >= range.from && w.measuredAt <= range.to)
            : []
          : null,
        workouts: can('workouts')
          ? [...workouts.values()]
              .filter((w) => overlaps(w.startedAt, w.endedAt, range))
              .map(({ metrics, ...workout }) =>
                metrics && workout.startedAt >= range.metricsFrom
                  ? {
                      ...workout,
                      metrics: {
                        distanceM: types.distance && can('distance') ? metrics.distanceM : null,
                        heart: types.heart && can('heartRate') ? metrics.heart : [],
                      },
                    }
                  : workout,
              )
          : [],
        ...(types.heart
          ? {
              heart: {
                resting: can('restingHr') ? resting.filter(inRange) : [],
                hrv: {
                  method: config.platform === 'health_connect' ? 'rmssd' : 'sdnn',
                  readings: can('hrv') ? hrv.filter(inRange) : [],
                },
              },
            }
          : {}),
      });
    },
    revoke: () => {
      control.revoked = true;
      granted = [];
      return Promise.resolve();
    },
    openSettings: () => {
      control.settingsOpened += 1;
      return Promise.resolve();
    },
    openInstall: () => {
      control.installOpened += 1;
      return Promise.resolve();
    },
  };
}
