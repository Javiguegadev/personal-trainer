/**
 * The health sync (spec 027 AC3, AC4): reads Apple Health or Health Connect on the device, summarises
 * the samples with `@pt/core` and hands the requests to the offline queue. It never runs in the
 * background (D6): on app open and on the way back to the foreground (at most every 15 min), on
 * pull-to-refresh on Today, and right after "Conectar". One sync at a time.
 */
import type { HealthImportRequest } from '@pt/contracts';
import {
  buildHealthImportRequests,
  healthFullReadDue,
  healthMetricsFrom,
  healthReadRange,
  healthRereadRange,
  healthSyncDue,
  type HealthDayClock,
  type HealthStoreRead,
  type HealthSyncReason,
  type HealthWorkoutNameKey,
} from '@pt/core';
import { useSyncExternalStore } from 'react';
import { loadHealthStore } from './source';
import {
  connectHealthState,
  disconnectHealthState,
  getHealthState,
  updateHealthState,
  type HealthDeviceState,
} from './state';
import {
  permissionsFor,
  type HealthAvailability,
  type HealthReadTypes,
  type HealthStore,
} from './types';

/** Whether a sync is reading the store, or the last one could not (the screen offers a retry). */
export type HealthSyncStatus = 'idle' | 'syncing' | 'error';

export interface HealthSyncInput {
  reason: HealthSyncReason;
  today: string;
  clock: HealthDayClock;
  /** What this user may have read (`healthReadTypes`): the rest is neither read nor sent. */
  allowed: HealthReadTypes;
  /** The estimated maximum the zones use; null for none (spec 040 AC11). */
  maxHr: number | null;
  nameOf: (key: HealthWorkoutNameKey) => string;
  /** Queues one import (the offline-safe mutation, D23). */
  send: (request: HealthImportRequest) => void;
}

export type HealthSyncResult = 'synced' | 'skipped' | 'failed';

let status: HealthSyncStatus = 'idle';
let running: Promise<HealthSyncResult> | null = null;
const listeners = new Set<() => void>();

function setStatus(next: HealthSyncStatus) {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
}

const EMPTY_READ: HealthStoreRead = { sleep: [], weights: null, workouts: [] };

/** This build's store and whether the device can connect (AC1, AC2). */
export async function healthAvailability(): Promise<{
  store: HealthStore | null;
  availability: HealthAvailability;
}> {
  const store = await loadHealthStore();
  return { store, availability: store ? await store.availability() : 'unavailable' };
}

/** What the store had in the days of a full read, new or not. */
const foundIn = (requests: readonly HealthImportRequest[]) => ({
  nights: requests.reduce((sum, r) => sum + r.sleep.length, 0),
  weights: requests.reduce((sum, r) => sum + r.weights.length, 0),
  workouts: requests.reduce((sum, r) => sum + r.workouts.length, 0),
});

async function sync(store: HealthStore, input: HealthSyncInput): Promise<HealthSyncResult> {
  const state = getHealthState();
  // Decided on every sync: only what was asked for and is still allowed (spec 040, Safety).
  const types: HealthReadTypes = {
    weight: state.weightRead && input.allowed.weight,
    heart: state.heartRead && input.allowed.heart,
    distance: state.distanceRead && input.allowed.distance,
  };
  const now = new Date();
  const recordedAt = now.toISOString();

  const granted = await store.granted();
  if (granted) {
    const asked = permissionsFor(types);
    updateHealthState({
      permissionRemoved: state.granted.some((p) => asked.includes(p) && !granted.includes(p)),
      granted: [...new Set([...state.granted, ...granted])],
    });
  }

  // Incremental when the anchors still hold; otherwise, or once a day (D33), the 28 days again (D7, AC4).
  const changes = state.anchors ? await store.changes(state.anchors, types) : null;
  const anchors = changes ? changes.anchors : await store.startChanges(types);
  const full =
    !changes || healthFullReadDue({ reason: input.reason, lastFullAt: state.lastFullAt, now });
  const range = !full
    ? healthRereadRange({ touched: changes.touched, now, today: input.today, clock: input.clock })
    : healthReadRange({ now, today: input.today });
  const metricsFrom = healthMetricsFrom({
    reason: input.reason,
    full,
    firstFull: state.lastFullAt === null,
    from: range?.from ?? recordedAt,
    now,
  });
  const read = range
    ? await store.read({ from: range.from, to: recordedAt, metricsFrom }, types)
    : EMPTY_READ;

  const requests = buildHealthImportRequests({
    platform: store.platform,
    read,
    firstDay: range?.firstDay ?? null,
    deletedWorkoutIds: changes?.deletedWorkoutIds ?? [],
    today: input.today,
    recordedAt,
    clock: input.clock,
    nameOf: input.nameOf,
    maxHr: input.maxHr,
  });
  // "Desconectar" while the store was being read: nothing is sent, and the anchors stay deleted.
  if (getHealthState().platform !== store.platform) return 'skipped';
  // The anchors move once the requests are in the queue, which keeps them across a restart.
  for (const request of requests) input.send(request);
  updateHealthState({
    anchors,
    lastSyncAt: recordedAt,
    ...(full ? { lastFullAt: recordedAt, lastFound: foundIn(requests) } : {}),
    lastCounts: { nights: 0, weights: 0, workouts: 0 },
    countsFor: recordedAt,
  });
  return 'synced';
}

/** Runs a sync when one is due; joins the one already running. */
export function runHealthSync(input: HealthSyncInput): Promise<HealthSyncResult> {
  if (running) return running;
  const state = getHealthState();
  if (!state.platform) return Promise.resolve('skipped');
  if (!healthSyncDue({ reason: input.reason, lastSyncAt: state.lastSyncAt, now: new Date() })) {
    return Promise.resolve('skipped');
  }
  running = (async (): Promise<HealthSyncResult> => {
    const store = await loadHealthStore();
    if (!store || store.platform !== state.platform) return 'skipped';
    setStatus('syncing');
    try {
      const result = await sync(store, input);
      setStatus('idle');
      return result;
    } catch {
      // The anchors did not move: the next sync reads the same changes again.
      setStatus('error');
      return 'failed';
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/**
 * "Conectar" (AC3): the system sheet asks only to read, and only what this user may have read (spec 040
 * AC1); once answered, the first sync reads the last 28 days. Health Connect says when nothing
 * was granted: the device then stays disconnected.
 */
export async function connectHealth(
  input: Omit<HealthSyncInput, 'reason'>,
): Promise<'connected' | 'denied' | 'unavailable' | 'failed'> {
  const { store, availability } = await healthAvailability();
  if (!store || availability !== 'available') return 'unavailable';
  try {
    if (!(await store.requestPermissions(input.allowed))) return 'denied';
  } catch {
    return 'failed';
  }
  connectHealthState(store.platform, input.allowed);
  await runHealthSync({ ...input, reason: 'connect' });
  return 'connected';
}

/** Whether a connection made before 0.4.0, or under a flag, can read more now (spec 040 AC2). */
export function healthMoreToAllow(
  state: HealthDeviceState,
  allowed: HealthReadTypes,
): { heart: boolean; distance: boolean } | null {
  if (!state.platform) return null;
  const heart = allowed.heart && !state.heartRead;
  const distance = allowed.distance && !state.distanceRead;
  return heart || distance ? { heart, distance } : null;
}

/**
 * "Permitir" (spec 040 AC2): asks for the new types and reads the 28 days again. What was refused stays
 * without samples and the rest goes on (AC3).
 */
export async function allowMoreHealth(
  input: Omit<HealthSyncInput, 'reason'>,
): Promise<'allowed' | 'failed'> {
  const store = await loadHealthStore();
  const state = getHealthState();
  if (!store || store.platform !== state.platform) return 'failed';
  const types = { ...input.allowed, weight: state.weightRead && input.allowed.weight };
  try {
    await store.requestPermissions(types);
  } catch {
    return 'failed';
  }
  // Coming back from the sheet may have started a sync without the new types.
  await running;
  if (getHealthState().platform !== store.platform) return 'failed';
  updateHealthState({
    heartRead: getHealthState().heartRead || types.heart,
    distanceRead: getHealthState().distanceRead || types.distance,
  });
  await runHealthSync({ ...input, reason: 'full' });
  return 'allowed';
}

/**
 * "Desconectar" (AC6): no read from this moment and the anchors go; Health Connect gets its
 * permissions back. What was imported stays.
 */
export async function disconnectHealth(): Promise<void> {
  disconnectHealthState();
  setStatus('idle');
  const store = await loadHealthStore();
  await store?.revoke().catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => status;

export function useHealthSyncStatus(): HealthSyncStatus {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
