import type { HealthPlatform } from '@pt/contracts';
import type { HealthStoreRead } from '@pt/core';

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

/** What is read: weight never under `ed_soft_stop` (AC3, AC10). Sleep and workouts always. */
export interface HealthReadTypes {
  weight: boolean;
}

/**
 * Where the store's change feeds stand (HealthKit anchors per type, Health Connect's changes token).
 * Opaque, kept on the device only (AC4).
 */
export type HealthAnchors = Readonly<Record<string, string>>;

/** What changed in the store since the anchors. */
export interface HealthChanges {
  /** The time that dates each changed sample: a sleep's end, a weight's reading, a workout's start. */
  touched: string[];
  /** Store ids of workouts the store deleted (AC16). */
  deletedWorkoutIds: string[];
  anchors: HealthAnchors;
}

/**
 * Android tells which permissions are granted: `removed` once one asked for was taken away (AC5).
 * HealthKit never says whether reading was refused: `unknown`.
 */
export type HealthPermissionStatus = 'granted' | 'removed' | 'unknown';

export interface HealthStore {
  platform: HealthPlatform;
  availability(): Promise<HealthAvailability>;
  /**
   * Shows the system sheet (read only, AC3) and resolves once the user answered: false when nothing
   * was granted (Android only; HealthKit does not tell).
   */
  requestPermissions(types: HealthReadTypes): Promise<boolean>;
  permissionStatus(types: HealthReadTypes): Promise<HealthPermissionStatus>;
  /** Opens the change feeds at this moment, before a full read, so nothing written meanwhile is lost. */
  startChanges(types: HealthReadTypes): Promise<HealthAnchors>;
  /** What changed since `anchors`, or null when an anchor was lost or a token expired (AC4). */
  changes(anchors: HealthAnchors, types: HealthReadTypes): Promise<HealthChanges | null>;
  /** Every sample from `from` to `to`; the types without permission come back empty. */
  read(range: { from: string; to: string }, types: HealthReadTypes): Promise<HealthStoreRead>;
  /** "Desconectar" (AC6): Health Connect lets the app give its permissions back; HealthKit does not. */
  revoke(): Promise<void>;
  /** Health Connect, or the Salud app on iOS (an app cannot open its own page in Salud). */
  openSettings(): Promise<void>;
  /** Android without Health Connect: its Play Store page (AC2). */
  openInstall(): Promise<void>;
}
