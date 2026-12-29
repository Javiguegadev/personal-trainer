import type { HealthPlatform } from '@pt/contracts';
import type { HealthReadTypes, HealthStoreRead } from '@pt/core';

/**
 * Apple Health or Health Connect as the app reads it (spec 027). Each platform has its source
 * (`source.ios.ts`, `source.ts` for Android, `source.web.ts`): it asks the store for samples and
 * normalises them; the rules live in `@pt/core`. Raw samples never leave the phone.
 */

/**
 * Whether this device can connect: `unavailable` on the web, in Expo Go (no native module) and on a
 * device without the store; `provider_missing` on Android without Health Connect, or with a version
 * too old to use (AC2).
 */
export type HealthAvailability = 'available' | 'unavailable' | 'provider_missing';

/** What is read, decided by `healthReadTypes` in `@pt/core`. Sleep and workouts always. */
export type { HealthReadTypes };

/** Each permission of the stores, by our name. */
export const HEALTH_PERMISSIONS = [
  'sleep',
  'workouts',
  'weight',
  'restingHr',
  'hrv',
  'heartRate',
  'distance',
] as const;
export type HealthPermission = (typeof HEALTH_PERMISSIONS)[number];

/** The permissions that reading `types` needs. */
export const permissionsFor = (types: HealthReadTypes): HealthPermission[] => [
  'sleep',
  'workouts',
  ...(types.weight ? (['weight'] as const) : []),
  ...(types.heart ? (['restingHr', 'hrv', 'heartRate'] as const) : []),
  ...(types.distance ? (['distance'] as const) : []),
];

/**
 * Where the store's change feeds stand (HealthKit anchors per type, Health Connect's changes token).
 * Opaque, kept on the device only (AC4).
 */
export type HealthAnchors = Readonly<Record<string, string>>;

/** What changed in the store since the anchors. */
export interface HealthChanges {
  /**
   * The time that dates each changed sample: a sleep's end, a weight's or a heart value's reading, a
   * workout's start. The heart rate inside workouts is not followed: it is read with each workout.
   */
  touched: string[];
  /** Store ids of workouts the store deleted (AC16). */
  deletedWorkoutIds: string[];
  anchors: HealthAnchors;
}

export interface HealthRange {
  from: string;
  to: string;
  metricsFrom: string;
}

export interface HealthStore {
  platform: HealthPlatform;
  availability(): Promise<HealthAvailability>;
  /**
   * Shows the system sheet (read only, AC3) and resolves once the user answered: false when nothing
   * was granted (Android only; HealthKit does not tell).
   */
  requestPermissions(types: HealthReadTypes): Promise<boolean>;
  /** The permissions the user gives now; null on HealthKit, which never says what was refused. */
  granted(): Promise<HealthPermission[] | null>;
  /** Opens the change feeds at this moment, before a full read, so nothing written meanwhile is lost. */
  startChanges(types: HealthReadTypes): Promise<HealthAnchors>;
  /** What changed since `anchors`, or null when an anchor was lost or a token expired (AC4). */
  changes(anchors: HealthAnchors, types: HealthReadTypes): Promise<HealthChanges | null>;
  /**
   * Every sample from `from` to `to`; the types without permission come back empty. The workouts that
   * started from `metricsFrom` bring their heart rate and distance (spec 040).
   */
  read(range: HealthRange, types: HealthReadTypes): Promise<HealthStoreRead>;
  /** "Desconectar" (AC6): Health Connect lets the app give its permissions back; HealthKit does not. */
  revoke(): Promise<void>;
  /** Health Connect, or the Salud app on iOS (an app cannot open its own page in Salud). */
  openSettings(): Promise<void>;
  /** Android without Health Connect: its Play Store page (AC2). */
  openInstall(): Promise<void>;
}
