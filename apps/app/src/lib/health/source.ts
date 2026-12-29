import type { HealthPlatform } from '@pt/contracts';
import {
  healthConnectOriginName,
  healthConnectSleepSamples,
  type HealthReading,
  type HealthStoreRead,
  type RawHealthWorkout,
} from '@pt/core';
import { Linking, TurboModuleRegistry } from 'react-native';
import type * as HealthConnectModule from 'react-native-health-connect';
import type { Permission, RecordType } from 'react-native-health-connect';
import {
  HEALTH_PERMISSIONS,
  permissionsFor,
  type HealthAnchors,
  type HealthChanges,
  type HealthPermission,
  type HealthReadTypes,
  type HealthStore,
} from './types';

/**
 * Health Connect on Android (`react-native-health-connect`, spec 027), read only. The package looks
 * its native module up when it is imported, which throws where it is missing (Expo Go): it is
 * imported only once the module is known to be there. `source.ios.ts` is Apple Health and
 * `source.web.ts` the web.
 */
type HealthConnect = typeof HealthConnectModule;

/** The Health Connect app, on Android 13 and earlier (AC2). */
const PROVIDER = 'com.google.android.apps.healthdata';
const PLAY_STORE = `market://details?id=${PROVIDER}&url=healthconnect%3A%2F%2Fonboarding`;
const PLAY_STORE_WEB = `https://play.google.com/store/apps/details?id=${PROVIDER}`;

/** `SdkAvailabilityStatus`. */
const SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED = 2;
const SDK_AVAILABLE = 3;

let loading: Promise<HealthConnect | null> | null = null;
let initialized: Promise<boolean> | null = null;

function loadHealthConnect(): Promise<HealthConnect | null> {
  loading ??= TurboModuleRegistry.get('HealthConnect')
    ? import('react-native-health-connect').catch(() => null)
    : Promise.resolve(null);
  return loading;
}

/** The client, initialised once; every call but the status check needs it. */
async function client(): Promise<HealthConnect> {
  const hc = await loadHealthConnect();
  if (!hc) throw new Error('Health Connect is not available in this build');
  initialized ??= hc.initialize().catch(() => {
    initialized = null;
    return false;
  });
  if (!(await initialized)) throw new Error('Health Connect did not start');
  return hc;
}

const RECORD_TYPES = {
  sleep: 'SleepSession',
  workouts: 'ExerciseSession',
  weight: 'Weight',
  restingHr: 'RestingHeartRate',
  hrv: 'HeartRateVariabilityRmssd',
  heartRate: 'HeartRate',
  distance: 'Distance',
} as const satisfies Record<HealthPermission, RecordType>;

const askedTypes = (types: HealthReadTypes): RecordType[] =>
  permissionsFor(types).map((permission) => RECORD_TYPES[permission]);

/** Written every few seconds or minutes all day long: read inside the workouts, never followed. */
const NOT_FOLLOWED: readonly RecordType[] = ['HeartRate', 'Distance'];

const readPermissions = (types: HealthReadTypes): Permission[] =>
  askedTypes(types).map((recordType) => ({ accessType: 'read', recordType }));

async function allGranted(hc: HealthConnect): Promise<Set<string>> {
  return new Set(
    (await hc.getGrantedPermissions())
      .filter((p) => p.accessType === 'read')
      .map((p) => p.recordType),
  );
}

/** The asked types the user still lets the app read. */
async function grantedTypes(hc: HealthConnect, types: HealthReadTypes): Promise<RecordType[]> {
  const granted = await allGranted(hc);
  return askedTypes(types).filter((type) => granted.has(type));
}

async function followedTypes(hc: HealthConnect, types: HealthReadTypes): Promise<RecordType[]> {
  return (await grantedTypes(hc, types)).filter((type) => !NOT_FOLLOWED.includes(type));
}

/** A changes token is for one set of types: another set needs a full read. */
const typesKey = (recordTypes: readonly RecordType[]) => [...recordTypes].sort().join(',');

async function readAll<T extends RecordType>(
  hc: HealthConnect,
  recordType: T,
  range: { from: string; to: string },
) {
  const records: Awaited<ReturnType<typeof hc.readRecords<T>>>['records'] = [];
  let pageToken: string | undefined;
  do {
    const page = await hc.readRecords(recordType, {
      timeRangeFilter: { operator: 'between', startTime: range.from, endTime: range.to },
      pageSize: 1000,
      pageToken,
    });
    records.push(...page.records);
    pageToken = page.pageToken || undefined;
  } while (pageToken);
  return records;
}

async function heartRateIn(
  hc: HealthConnect,
  range: { from: string; to: string },
): Promise<HealthReading[]> {
  return (await readAll(hc, 'HeartRate', range)).flatMap((record) =>
    record.samples.map((sample) => ({
      at: sample.time,
      value: sample.beatsPerMinute,
      source: record.metadata?.dataOrigin,
    })),
  );
}

/** The distance the workout's own app wrote during it, in metres. */
async function distanceOf(
  hc: HealthConnect,
  range: { from: string; to: string },
  origin: string | undefined,
): Promise<number | null> {
  if (!origin) return null;
  const total = await hc.aggregateRecord({
    recordType: 'Distance',
    timeRangeFilter: { operator: 'between', startTime: range.from, endTime: range.to },
    dataOriginFilter: [origin],
  });
  return total.DISTANCE?.inMeters || null;
}

const store: HealthStore = {
  platform: 'health_connect',

  async availability() {
    const hc = await loadHealthConnect();
    if (!hc) return 'unavailable';
    try {
      const status = await hc.getSdkStatus(PROVIDER);
      if (status === SDK_AVAILABLE) return 'available';
      return status === SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED
        ? 'provider_missing'
        : 'unavailable';
    } catch {
      return 'unavailable';
    }
  },

  async requestPermissions(types) {
    const hc = await client();
    // Read only: nothing is ever written to Health Connect (AC3).
    const granted = await hc.requestPermission(readPermissions(types));
    return granted.some((p) => p.accessType === 'read');
  },

  async granted() {
    const granted = await allGranted(await client());
    return HEALTH_PERMISSIONS.filter((permission) => granted.has(RECORD_TYPES[permission]));
  },

  async startChanges(types): Promise<HealthAnchors> {
    const hc = await client();
    const recordTypes = await followedTypes(hc, types);
    if (recordTypes.length === 0) return {};
    // Without a token the module asks for a new one: the feed starts now.
    const { nextChangesToken } = await hc.getChanges({ recordTypes });
    return { token: nextChangesToken, types: typesKey(recordTypes) };
  },

  async changes(anchors, types): Promise<HealthChanges | null> {
    if (!anchors.token) return null;
    const hc = await client();
    const recordTypes = await followedTypes(hc, types);
    if (typesKey(recordTypes) !== anchors.types) return null;
    const touched: string[] = [];
    const deletedWorkoutIds: string[] = [];
    let token = anchors.token;
    try {
      for (;;) {
        const page = await hc.getChanges({ changesToken: token });
        // A token older than 30 days expires: the next read is a full one (AC4).
        if (page.changesTokenExpired) return null;
        for (const { record } of page.upsertionChanges) {
          if (record.recordType === 'SleepSession') touched.push(record.endTime);
          else if (
            record.recordType === 'Weight' ||
            record.recordType === 'RestingHeartRate' ||
            record.recordType === 'HeartRateVariabilityRmssd'
          )
            touched.push(record.time);
          else if (record.recordType === 'ExerciseSession') touched.push(record.startTime);
        }
        // A deletion does not say its type: an id that is not an imported workout changes nothing.
        deletedWorkoutIds.push(...page.deletionChanges.map((change) => change.recordId));
        token = page.nextChangesToken;
        if (!page.hasMore) break;
      }
    } catch {
      return null;
    }
    return { touched, deletedWorkoutIds, anchors: { ...anchors, token } };
  },

  async read(range, types) {
    const hc = await client();
    const granted = new Set(await grantedTypes(hc, types));
    const [sessions, weights, exercises, resting, hrv] = await Promise.all([
      granted.has('SleepSession') ? readAll(hc, 'SleepSession', range) : Promise.resolve([]),
      granted.has('Weight') ? readAll(hc, 'Weight', range) : Promise.resolve([]),
      granted.has('ExerciseSession') ? readAll(hc, 'ExerciseSession', range) : Promise.resolve([]),
      granted.has('RestingHeartRate')
        ? readAll(hc, 'RestingHeartRate', range)
        : Promise.resolve([]),
      granted.has('HeartRateVariabilityRmssd')
        ? readAll(hc, 'HeartRateVariabilityRmssd', range)
        : Promise.resolve([]),
    ]);
    const workouts: RawHealthWorkout[] = [];
    for (const exercise of exercises) {
      const id = exercise.metadata?.id;
      if (!id) continue;
      workouts.push({
        externalId: id,
        type: exercise.exerciseType,
        startedAt: exercise.startTime,
        endedAt: exercise.endTime,
        // Health Connect gives no active time: start and end decide.
        minutes: null,
        originName: healthConnectOriginName(exercise.metadata?.dataOrigin),
        ...(Date.parse(exercise.startTime) >= Date.parse(range.metricsFrom) &&
        (granted.has('HeartRate') || granted.has('Distance'))
          ? {
              metrics: {
                distanceM: granted.has('Distance')
                  ? await distanceOf(
                      hc,
                      { from: exercise.startTime, to: exercise.endTime },
                      exercise.metadata?.dataOrigin,
                    )
                  : null,
                heart: granted.has('HeartRate')
                  ? await heartRateIn(hc, { from: exercise.startTime, to: exercise.endTime })
                  : [],
              },
            }
          : {}),
      });
    }
    const read: HealthStoreRead = {
      sleep: sessions.flatMap((session) =>
        healthConnectSleepSamples(session, session.metadata?.dataOrigin),
      ),
      weights: types.weight
        ? weights.map((w) => ({ measuredAt: w.time, kg: w.weight.inKilograms }))
        : null,
      workouts,
      ...(types.heart
        ? {
            heart: {
              resting: resting.map((r) => ({
                at: r.time,
                value: r.beatsPerMinute,
                source: r.metadata?.dataOrigin,
              })),
              hrv: {
                method: 'rmssd' as const,
                readings: hrv.map((r) => ({
                  at: r.time,
                  value: r.heartRateVariabilityMillis,
                  source: r.metadata?.dataOrigin,
                })),
              },
            },
          }
        : {}),
    };
    return read;
  },

  async revoke() {
    const hc = await client();
    await hc.revokeAllPermissions();
  },

  async openSettings() {
    const hc = await client();
    hc.openHealthConnectSettings();
  },

  async openInstall() {
    try {
      await Linking.openURL(PLAY_STORE);
    } catch {
      await Linking.openURL(PLAY_STORE_WEB);
    }
  },
};

/** The store of this device, named on the source lines of a sleep or a weight (spec 027 AC9, AC12). */
export const deviceHealthPlatform: HealthPlatform | null = 'health_connect';

/** Health Connect on Android, or null in a build without its module (Expo Go, AC1). */
export async function loadHealthStore(): Promise<HealthStore | null> {
  return (await loadHealthConnect()) ? store : null;
}
