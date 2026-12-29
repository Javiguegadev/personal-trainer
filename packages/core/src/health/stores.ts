import type { HealthSleepSample } from './sleep';

/**
 * What each store gives, in the shape the rules of spec 027 read. The device asks Apple Health
 * (HealthKit) and Health Connect for their records and passes the raw values here.
 */

/** `HKCategoryValueSleepAnalysis`: every asleep value is `asleep` (AC7). */
export function healthKitSleepStage(value: number): HealthSleepSample['stage'] | null {
  switch (value) {
    case 0: // inBed
      return 'in_bed';
    case 1: // asleepUnspecified
    case 3: // asleepCore
    case 4: // asleepDeep
    case 5: // asleepREM
      return 'asleep';
    case 2: // awake
      return 'awake';
    default:
      return null;
  }
}

/** The phase of an asleep value of HealthKit; Apple's "core" sleep is light sleep (spec 040 AC5). */
export function healthKitSleepPhase(value: number): HealthSleepSample['phase'] {
  return value === 3 ? 'light' : value === 4 ? 'deep' : value === 5 ? 'rem' : undefined;
}

/** The phases among Health Connect's `SleepStageType`. */
const HEALTH_CONNECT_PHASES: Readonly<Record<number, HealthSleepSample['phase']>> = {
  4: 'light',
  5: 'deep',
  6: 'rem',
};

/** Health Connect's `SleepStageType`. */
const HEALTH_CONNECT_SLEEP_STAGES: Readonly<Record<number, HealthSleepSample['stage']>> = {
  1: 'awake', // AWAKE
  2: 'asleep', // SLEEPING
  3: 'awake', // OUT_OF_BED
  4: 'asleep', // LIGHT
  5: 'asleep', // DEEP
  6: 'asleep', // REM
  7: 'awake', // AWAKE_IN_BED
};

export interface HealthConnectSleepSession {
  startTime: string;
  endTime: string;
  stages?: readonly { startTime: string; endTime: string; stage: number }[];
}

/**
 * A Health Connect sleep session as samples: the session is time in bed, and its stages, when it has
 * any, say when the user slept (an unknown stage says nothing). In-bed time counts only where no
 * source recorded asleep samples (D12), so a session with stages counts its sleep stages.
 */
export function healthConnectSleepSamples(
  session: HealthConnectSleepSession,
  source?: string,
): HealthSleepSample[] {
  const from = source === undefined ? {} : { source };
  const samples: HealthSleepSample[] = [
    { start: session.startTime, end: session.endTime, stage: 'in_bed', ...from },
  ];
  for (const stage of session.stages ?? []) {
    const mapped = HEALTH_CONNECT_SLEEP_STAGES[stage.stage];
    const phase = HEALTH_CONNECT_PHASES[stage.stage];
    if (mapped)
      samples.push({
        start: stage.startTime,
        end: stage.endTime,
        stage: mapped,
        ...(phase ? { phase } : {}),
        ...from,
      });
  }
  return samples;
}

const MINUTES_PER_UNIT: Readonly<Record<string, number>> = {
  s: 1 / 60,
  min: 1,
  hr: 60,
  h: 60,
};

/** A HealthKit workout's duration (pauses left out) in minutes, or null to use its start and end. */
export function healthKitWorkoutMinutes(
  duration: { quantity: number; unit: string } | undefined,
): number | null {
  if (!duration || !Number.isFinite(duration.quantity)) return null;
  const factor = MINUTES_PER_UNIT[duration.unit];
  return factor === undefined ? null : duration.quantity * factor;
}

/**
 * The app that recorded a HealthKit sample (AC15). Apple's own sources are named after the user's
 * device ("Apple Watch de Javi"), so they are shown by kind only, never by that name.
 */
export function healthKitOriginName(source: {
  name: string;
  bundleIdentifier: string;
  productType?: string;
}): string | null {
  if (source.bundleIdentifier.toLowerCase().startsWith('com.apple.')) {
    if (source.productType?.startsWith('Watch')) return 'Apple Watch';
    if (source.productType?.startsWith('iPhone')) return 'iPhone';
    return null;
  }
  const name = source.name.trim();
  return name === '' ? null : name;
}

/**
 * Health Connect gives the package of the app that wrote a record, not its name: the apps that most
 * often write workouts are named; any other shows no app (AC15).
 */
const HEALTH_CONNECT_APPS: Readonly<Record<string, string>> = {
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.strava': 'Strava',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.samsung.android.app.health': 'Samsung Health',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'fi.polar.polarflow': 'Polar Flow',
  'com.huawei.health': 'Huawei Health',
  'com.xiaomi.wearable': 'Mi Fitness',
  'com.xiaomi.hm.health': 'Zepp Life',
  'com.huami.watch.hmwatchmanager': 'Zepp',
  'com.withings.wiscale2': 'Withings',
  'com.ouraring.oura': 'Oura',
  'com.stt.android.suunto': 'Suunto',
  'com.nike.plusgps': 'Nike Run Club',
  'com.runtastic.android': 'adidas Running',
  'com.whoop.android': 'WHOOP',
};

export function healthConnectOriginName(packageName: string | undefined): string | null {
  return packageName ? (HEALTH_CONNECT_APPS[packageName] ?? null) : null;
}
