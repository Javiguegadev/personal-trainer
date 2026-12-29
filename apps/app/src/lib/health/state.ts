/**
 * What the health import keeps on the device (spec 027), one copy per user, never sent to the API:
 * the connected store, its anchors or changes token (AC4), the last sync and what it brought (AC5),
 * the held weights waiting for "Añadir" or "Descartar" and the discarded ones (AC11, D4). Deleted on sign-out (spec 003 AC22). Read and written in try/catch through
 * `storage`: without storage the device reads the 28 days again, which imports nothing twice.
 */
import {
  HealthHeldWeightSchema,
  HealthPlatformSchema,
  type HealthHeldWeight,
  type HealthImportRequest,
  type HealthImportResponse,
  type HealthPlatform,
} from '@pt/contracts';
import { healthSummaryCounts } from '@pt/core';
import { useSyncExternalStore } from 'react';
import { storage } from '../storage';
import {
  HEALTH_PERMISSIONS,
  type HealthAnchors,
  type HealthPermission,
  type HealthReadTypes,
} from './types';

export interface HealthCounts {
  nights: number;
  weights: number;
  workouts: number;
}

export interface HealthDeviceState {
  /** The connected store; null when not connected (or after "Desconectar", AC6). */
  platform: HealthPlatform | null;
  /** Whether weight was asked for: never under `ed_soft_stop` (AC3). */
  weightRead: boolean;
  /** Whether the heart data and the distance were asked for (spec 040 AC2): not before 0.4.0. */
  heartRead: boolean;
  distanceRead: boolean;
  /** Health Connect: the permissions given at any time, so only one of them can be "retirado" (AC3). */
  granted: HealthPermission[];
  /** "Ahora no" on the "Ahora también podemos leer…" card of Today: for good (spec 040 AC2). */
  moreDismissed: boolean;
  /** Null means the next sync reads the 28 days (D7, AC4). */
  anchors: HealthAnchors | null;
  lastSyncAt: string | null;
  /** The last read of the 28 days, and what the store had in them (D33). */
  lastFullAt: string | null;
  lastFound: HealthCounts | null;
  /** What the last sync brought (AC5), counted as its writes reach the API. */
  lastCounts: HealthCounts | null;
  /** The device time of the last sync, which its writes carry. */
  countsFor: string | null;
  /** Health Connect: a permission asked for was taken away (AC5). */
  permissionRemoved: boolean;
  held: HealthHeldWeight[];
  /** Held weights the user discarded, by `heldKey`: a 28-day read again does not ask twice (D4). */
  discarded: string[];
}

const KEY_PREFIX = 'pt.health.v1.';
/** What a connection starts from, and what "Desconectar" leaves. */
const NOT_READ = {
  weightRead: false,
  heartRead: false,
  distanceRead: false,
  granted: [],
  anchors: null,
  lastSyncAt: null,
  lastFullAt: null,
  lastFound: null,
  lastCounts: null,
  countsFor: null,
  permissionRemoved: false,
  held: [],
} satisfies Partial<HealthDeviceState>;
const EMPTY: HealthDeviceState = {
  platform: null,
  ...NOT_READ,
  moreDismissed: false,
  discarded: [],
};

/** A held weight is the same one when its day and value are. */
export const heldKey = (weight: { localDate: string; weightKg: number }) =>
  `${weight.localDate}|${weight.weightKg}`;

let userId: string | null = null;
let state: HealthDeviceState = EMPTY;
const listeners = new Set<() => void>();

const isString = (value: unknown): value is string => typeof value === 'string';
const isTime = (value: unknown): value is string =>
  isString(value) && Number.isFinite(Date.parse(value));
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function parseCounts(value: unknown): HealthCounts | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<Record<keyof HealthCounts, unknown>>;
  return isCount(raw.nights) && isCount(raw.weights) && isCount(raw.workouts)
    ? { nights: raw.nights, weights: raw.weights, workouts: raw.workouts }
    : null;
}

function parseAnchors(value: unknown): HealthAnchors | null {
  if (!value || typeof value !== 'object') return null;
  const anchors: Record<string, string> = {};
  for (const [key, anchor] of Object.entries(value as Record<string, unknown>)) {
    if (!isString(anchor)) return null;
    anchors[key] = anchor;
  }
  return anchors;
}

/** A copy written by another version of the app, or edited by hand, is read field by field. */
function parse(text: string | null): HealthDeviceState {
  if (!text) return EMPTY;
  try {
    const raw = JSON.parse(text) as Partial<Record<keyof HealthDeviceState, unknown>>;
    const platform = HealthPlatformSchema.safeParse(raw.platform);
    return {
      platform: platform.success ? platform.data : null,
      weightRead: raw.weightRead === true,
      heartRead: raw.heartRead === true,
      distanceRead: raw.distanceRead === true,
      granted: Array.isArray(raw.granted)
        ? HEALTH_PERMISSIONS.filter((p) => (raw.granted as unknown[]).includes(p))
        : [],
      moreDismissed: raw.moreDismissed === true,
      anchors: parseAnchors(raw.anchors),
      lastSyncAt: isTime(raw.lastSyncAt) ? raw.lastSyncAt : null,
      lastFullAt: isTime(raw.lastFullAt) ? raw.lastFullAt : null,
      lastFound: parseCounts(raw.lastFound),
      lastCounts: parseCounts(raw.lastCounts),
      countsFor: isTime(raw.countsFor) ? raw.countsFor : null,
      permissionRemoved: raw.permissionRemoved === true,
      held: Array.isArray(raw.held)
        ? raw.held.flatMap((item) => {
            const parsed = HealthHeldWeightSchema.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          })
        : [],
      discarded: Array.isArray(raw.discarded) ? raw.discarded.filter(isString) : [],
    };
  } catch {
    return EMPTY;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

/** Loads the signed-in user's copy (or forgets it on sign-out). */
export function setHealthUser(next: string | null): void {
  if (next === userId) return;
  userId = next;
  state = next ? parse(storage.getItem(KEY_PREFIX + next)) : EMPTY;
  emit();
}

export function getHealthState(): HealthDeviceState {
  return state;
}

export function updateHealthState(change: Partial<HealthDeviceState>): void {
  state = { ...state, ...change };
  if (userId) storage.setItem(KEY_PREFIX + userId, JSON.stringify(state));
  emit();
}

/**
 * "Conectar" (AC3): a new connection reads the 28 days. The discarded weights stay discarded (D4).
 */
export function connectHealthState(platform: HealthPlatform, types: HealthReadTypes): void {
  updateHealthState({
    ...NOT_READ,
    platform,
    weightRead: types.weight,
    heartRead: types.heart,
    distanceRead: types.distance,
  });
}

/** "Desconectar" (AC6): no more reads, the anchors go; what was imported stays on the server. */
export function disconnectHealthState(): void {
  updateHealthState({ ...NOT_READ, platform: null });
}

/** "Añadir" saved a held weight, or "Descartar" set it aside for good (AC11, D4). */
export function settleHeldWeight(weight: HealthHeldWeight, discard: boolean): void {
  const key = heldKey(weight);
  updateHealthState({
    held: state.held.filter((held) => heldKey(held) !== key),
    discarded:
      discard && !state.discarded.includes(key) ? [...state.discarded, key] : state.discarded,
  });
}

/**
 * An import reached the API, maybe one queued before a restart (D23): its held weights wait for the
 * user, a day it wrote is no longer held, and the counts of the sync it belongs to grow (AC5). An
 * answer that arrives after "Desconectar" changes nothing on the device.
 */
export function onHealthImported(
  response: HealthImportResponse,
  request: HealthImportRequest,
): void {
  if (!state.platform) return;
  const written = new Set(response.weights.written);
  const byDay = new Map(
    state.held.filter((held) => !written.has(held.localDate)).map((held) => [held.localDate, held]),
  );
  for (const held of response.weights.held) {
    if (!state.discarded.includes(heldKey(held))) byDay.set(held.localDate, held);
  }
  const held = [...byDay.values()].sort((a, b) => a.localDate.localeCompare(b.localDate));
  const counts = healthSummaryCounts(response);
  const lastCounts =
    request.recordedAt === state.countsFor && state.lastCounts
      ? {
          nights: state.lastCounts.nights + counts.nights,
          weights: state.lastCounts.weights + counts.weights,
          workouts: state.lastCounts.workouts + counts.workouts,
        }
      : state.lastCounts;
  updateHealthState({ held, lastCounts });
}

/** The API refused an import (4xx): the anchors moved past its samples, so the next read is full. */
export function onHealthRejected(): void {
  if (state.platform) updateHealthState({ anchors: null });
}

/** Deletes the copy of a user who signs out (spec 003 AC22). */
export function removeHealthState(user: string): void {
  storage.removeItem(KEY_PREFIX + user);
  if (user === userId) {
    state = EMPTY;
    emit();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => state;

export function useHealthState(): HealthDeviceState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
