import type { HealthPlatform } from '@pt/contracts';
import {
  healthKitOriginName,
  healthKitSleepPhase,
  healthKitSleepStage,
  healthKitWorkoutMinutes,
  type HealthReading,
  type HealthSleepSample,
  type HealthStoreRead,
  type HealthWeightSample,
  type RawHealthWorkout,
} from '@pt/core';
import type * as HealthKitModule from '@kingstinct/react-native-healthkit';
import { Linking, TurboModuleRegistry } from 'react-native';
import type { HealthAnchors, HealthChanges, HealthReadTypes, HealthStore } from './types';

/**
 * Apple Health through HealthKit (`@kingstinct/react-native-healthkit`, spec 027), read only. The
 * package creates its native objects when it is imported, which throws where they are missing (Expo
 * Go): it is imported only once the Nitro runtime is known to be there.
 */
type HealthKit = typeof HealthKitModule;

const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
const WEIGHT = 'HKQuantityTypeIdentifierBodyMass';
const WORKOUT = 'HKWorkoutTypeIdentifier';
const RESTING_HR = 'HKQuantityTypeIdentifierRestingHeartRate';
/** SDNN always: RMSSD is only in iOS 27, and the two are never mixed (spec 040 AC9). */
const HRV = 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN';
const HEART_RATE = 'HKQuantityTypeIdentifierHeartRate';
const BPM = 'count/min';

let loading: Promise<HealthKit | null> | null = null;

function loadHealthKit(): Promise<HealthKit | null> {
  loading ??= TurboModuleRegistry.get('NitroModules')
    ? import('@kingstinct/react-native-healthkit').catch(() => null)
    : Promise.resolve(null);
  return loading;
}

async function requireHealthKit(): Promise<HealthKit> {
  const kit = await loadHealthKit();
  if (!kit) throw new Error('HealthKit is not available in this build');
  return kit;
}

const iso = (date: Date) => date.toISOString();

type Source = {
  sourceRevision: { source: { name: string; bundleIdentifier: string }; productType?: string };
};

const originOf = (sample: Source) =>
  healthKitOriginName({
    name: sample.sourceRevision.source.name,
    bundleIdentifier: sample.sourceRevision.source.bundleIdentifier,
    productType: sample.sourceRevision.productType,
  });

const sourceOf = (sample: Source) => sample.sourceRevision.source.bundleIdentifier;

/** A value by the middle of its sample: a day's resting heart rate spans most of that day. */
const reading = (
  sample: { startDate: Date; endDate: Date; quantity: number } & Source,
): HealthReading => ({
  at: iso(new Date((sample.startDate.getTime() + sample.endDate.getTime()) / 2)),
  value: sample.quantity,
  source: sourceOf(sample),
});

function sleepSamples(
  samples: readonly ({ startDate: Date; endDate: Date; value: number } & Source)[],
): HealthSleepSample[] {
  const out: HealthSleepSample[] = [];
  for (const sample of samples) {
    const stage = healthKitSleepStage(sample.value);
    const phase = healthKitSleepPhase(sample.value);
    if (stage)
      out.push({
        start: iso(sample.startDate),
        end: iso(sample.endDate),
        stage,
        ...(phase ? { phase } : {}),
        source: sourceOf(sample),
      });
  }
  return out;
}

function workout(
  sample: {
    uuid: string;
    workoutActivityType: number;
    startDate: Date;
    endDate: Date;
    duration: { quantity: number; unit: string };
  } & Source,
): RawHealthWorkout {
  return {
    externalId: sample.uuid,
    type: sample.workoutActivityType,
    startedAt: iso(sample.startDate),
    endedAt: iso(sample.endDate),
    minutes: healthKitWorkoutMinutes(sample.duration),
    originName: originOf(sample),
  };
}

/** The anchored queries of the types read: one anchor per type. */
async function anchoredChanges(
  kit: HealthKit,
  anchors: HealthAnchors,
  types: HealthReadTypes,
  since?: Date,
): Promise<HealthChanges> {
  // `since` opens a feed at this moment: only samples from now on, and the store's newest anchor.
  const filter = since ? { date: { startDate: since } } : undefined;
  const touched: string[] = [];
  const next: Record<string, string> = {};

  const sleep = await kit.queryCategorySamplesWithAnchor(SLEEP, {
    limit: 0,
    anchor: anchors.sleep,
    filter,
  });
  for (const sample of sleep.samples) touched.push(iso(sample.endDate));
  next.sleep = sleep.newAnchor;

  if (types.weight) {
    const weight = await kit.queryQuantitySamplesWithAnchor(WEIGHT, {
      limit: 0,
      anchor: anchors.weight,
      unit: 'kg',
      filter,
    });
    for (const sample of weight.samples) touched.push(iso(sample.startDate));
    next.weight = weight.newAnchor;
  }

  if (types.heart) {
    const options = { limit: 0, filter };
    const resting = await kit.queryQuantitySamplesWithAnchor(RESTING_HR, {
      ...options,
      anchor: anchors.restingHr,
      unit: BPM,
    });
    const hrv = await kit.queryQuantitySamplesWithAnchor(HRV, {
      ...options,
      anchor: anchors.hrv,
      unit: 'ms',
    });
    for (const sample of [...resting.samples, ...hrv.samples]) touched.push(reading(sample).at);
    next.restingHr = resting.newAnchor;
    next.hrv = hrv.newAnchor;
  }

  const workouts = await kit.queryWorkoutSamplesWithAnchor({
    limit: 0,
    anchor: anchors.workouts,
    filter,
  });
  for (const sample of workouts.workouts) touched.push(iso(sample.startDate));
  next.workouts = workouts.newAnchor;

  return {
    touched,
    deletedWorkoutIds: workouts.deletedSamples.map((deleted) => deleted.uuid),
    anchors: next,
  };
}

const store: HealthStore = {
  platform: 'apple_health',

  async availability() {
    const kit = await loadHealthKit();
    if (!kit) return 'unavailable';
    try {
      return (await kit.isHealthDataAvailableAsync()) ? 'available' : 'unavailable';
    } catch {
      return 'unavailable';
    }
  },

  async requestPermissions(types) {
    const kit = await requireHealthKit();
    // Read only: nothing is ever written to Salud (AC3).
    // The distance comes with the workout, so it has no type of its own here (spec 040 AC1).
    await kit.requestAuthorization({
      toRead: [
        SLEEP,
        WORKOUT,
        ...(types.weight ? ([WEIGHT] as const) : []),
        ...(types.heart ? ([RESTING_HR, HRV, HEART_RATE] as const) : []),
      ],
    });
    // HealthKit never says what was refused: a refused type simply gives no samples (AC5).
    return true;
  },

  granted: () => Promise.resolve(null),

  async startChanges(types) {
    const kit = await requireHealthKit();
    return (await anchoredChanges(kit, {}, types, new Date())).anchors;
  },

  async changes(anchors, types) {
    if (!anchors.sleep || !anchors.workouts || (types.weight && !anchors.weight)) return null;
    if (types.heart && (!anchors.restingHr || !anchors.hrv)) return null;
    const kit = await requireHealthKit();
    try {
      return await anchoredChanges(kit, anchors, types);
    } catch {
      // A malformed or lost anchor throws: the next read is a full one (AC4).
      return null;
    }
  },

  async read(range, types) {
    const kit = await requireHealthKit();
    const filter = { date: { startDate: new Date(range.from), endDate: new Date(range.to) } };
    const [sleep, weights, workouts, resting, hrv] = await Promise.all([
      kit.queryCategorySamples(SLEEP, { limit: 0, filter }),
      types.weight
        ? kit.queryQuantitySamples(WEIGHT, { limit: 0, unit: 'kg', filter })
        : Promise.resolve(null),
      kit.queryWorkoutSamples({ limit: 0, filter }),
      types.heart
        ? kit.queryQuantitySamples(RESTING_HR, { limit: 0, unit: BPM, filter })
        : Promise.resolve([]),
      types.heart
        ? kit.queryQuantitySamples(HRV, { limit: 0, unit: 'ms', filter })
        : Promise.resolve([]),
    ]);
    const measured: RawHealthWorkout[] = [];
    // One after another: the heart rate of a workout may be thousands of samples.
    for (const sample of workouts) {
      const raw = workout(sample);
      if (raw.startedAt < range.metricsFrom || !(types.heart || types.distance)) {
        measured.push(raw);
        continue;
      }
      const heart = types.heart
        ? await kit.queryQuantitySamples(HEART_RATE, {
            limit: 0,
            unit: BPM,
            filter: { date: { startDate: sample.startDate, endDate: sample.endDate } },
          })
        : [];
      // In metres, whatever the units of the phone.
      const distanceM = types.distance ? (sample.totalDistance?.quantity ?? null) : null;
      measured.push({ ...raw, metrics: { distanceM, heart: heart.map(reading) } });
    }
    const read: HealthStoreRead = {
      sleep: sleepSamples(sleep),
      weights: weights
        ? weights.map((sample): HealthWeightSample => ({
            measuredAt: iso(sample.startDate),
            kg: sample.quantity,
          }))
        : null,
      workouts: measured,
      ...(types.heart
        ? {
            heart: {
              resting: resting.map(reading),
              hrv: { method: 'sdnn' as const, readings: hrv.map(reading) },
            },
          }
        : {}),
    };
    return read;
  },

  // An app cannot give HealthKit permissions back: the user does it in Salud.
  revoke: () => Promise.resolve(),

  async openSettings() {
    // Salud has no public link to an app's page: open Salud, or the app's settings without it.
    try {
      await Linking.openURL('x-apple-health://');
    } catch {
      await Linking.openSettings();
    }
  },

  openInstall: () => Promise.resolve(),
};

/** The store of this device, named on the source lines of a sleep or a weight (spec 027 AC9, AC12). */
export const deviceHealthPlatform: HealthPlatform | null = 'apple_health';

/** Apple Health on iOS, or null in a build without HealthKit (Expo Go, AC1). */
export async function loadHealthStore(): Promise<HealthStore | null> {
  return (await loadHealthKit()) ? store : null;
}
