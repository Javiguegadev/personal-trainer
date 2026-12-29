import type { HealthImportRequest, HealthImportResponse } from '@pt/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, string>();
vi.mock('../storage', () => ({
  storage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  },
}));

const {
  connectHealthState,
  disconnectHealthState,
  getHealthState,
  onHealthImported,
  onHealthRejected,
  removeHealthState,
  setHealthUser,
  settleHeldWeight,
  updateHealthState,
} = await import('./state');

const TYPES = { weight: true, heart: false, distance: false };
const RECORDED = '2026-12-16T08:00:00.000Z';
const request = (recordedAt = RECORDED) => ({ recordedAt }) as HealthImportRequest;
const held = (localDate: string, weightKg: number) => ({
  localDate,
  weightKg,
  measuredAt: `${localDate}T07:00:00.000Z`,
  previousKg: 70,
});
const response = (change: Partial<HealthImportResponse> = {}): HealthImportResponse => ({
  sleep: { written: [], skipped: [] },
  weights: { written: [], skipped: [], held: [] },
  workouts: { written: [], skipped: [], deleted: [] },
  metrics: { days: [], workouts: [] },
  weightsIgnored: false,
  targetsChange: null,
  ...change,
});

describe('health device state (spec 027 AC5, AC6, AC11, D4)', () => {
  beforeEach(() => {
    memory.clear();
    setHealthUser(null);
    setHealthUser('user-1');
  });

  it('keeps one copy per user and deletes it on sign-out', () => {
    connectHealthState('apple_health', TYPES);
    setHealthUser('user-2');
    expect(getHealthState().platform).toBeNull();
    setHealthUser('user-1');
    expect(getHealthState()).toMatchObject({ platform: 'apple_health', weightRead: true });
    removeHealthState('user-1');
    expect(getHealthState().platform).toBeNull();
    expect(memory.size).toBe(0);
  });

  it('reads a damaged copy field by field', () => {
    memory.set(
      'pt.health.v1.user-3',
      JSON.stringify({
        platform: 'fitbit',
        granted: ['heartRate', 'steps', 3],
        anchors: { sleep: 'a', weight: 3 },
        lastSyncAt: 'yesterday',
        lastCounts: { nights: 1, weights: -1, workouts: 0 },
        held: [held('2026-12-15', 75), { localDate: 'x' }],
        discarded: ['2026-12-01|80', 4],
      }),
    );
    setHealthUser('user-3');
    expect(getHealthState()).toEqual({
      platform: null,
      weightRead: false,
      heartRead: false,
      distanceRead: false,
      granted: ['heartRate'],
      moreDismissed: false,
      anchors: null,
      lastSyncAt: null,
      lastFullAt: null,
      lastFound: null,
      lastCounts: null,
      countsFor: null,
      permissionRemoved: false,
      held: [held('2026-12-15', 75)],
      discarded: ['2026-12-01|80'],
    });
    memory.set('pt.health.v1.user-4', '{not json');
    setHealthUser('user-4');
    expect(getHealthState().platform).toBeNull();
  });

  it('lists the held weights of an import, one per day, without the discarded ones', () => {
    connectHealthState('apple_health', TYPES);
    settleHeldWeight(held('2026-12-10', 80), true);
    onHealthImported(
      response({
        weights: {
          written: [],
          skipped: [],
          held: [held('2026-12-12', 76), held('2026-12-10', 80)],
        },
      }),
      request(),
    );
    onHealthImported(
      response({ weights: { written: [], skipped: [], held: [held('2026-12-12', 77)] } }),
      request(),
    );
    expect(getHealthState().held).toEqual([held('2026-12-12', 77)]);
  });

  it('drops a held weight once its day is written, or the user adds or discards it', () => {
    connectHealthState('apple_health', TYPES);
    onHealthImported(
      response({
        weights: {
          written: [],
          skipped: [],
          held: [held('2026-12-12', 76), held('2026-12-13', 77)],
        },
      }),
      request(),
    );
    onHealthImported(
      response({ weights: { written: ['2026-12-12'], skipped: [], held: [] } }),
      request(),
    );
    expect(getHealthState().held).toEqual([held('2026-12-13', 77)]);
    settleHeldWeight(held('2026-12-13', 77), false);
    expect(getHealthState()).toMatchObject({ held: [], discarded: [] });
  });

  it("counts what the last sync brought across its requests, not an older sync's", () => {
    connectHealthState('health_connect', TYPES);
    updateHealthState({ lastCounts: { nights: 0, weights: 0, workouts: 0 }, countsFor: RECORDED });
    const brought = response({
      sleep: { written: ['2026-12-15', '2026-12-16'], skipped: [] },
      workouts: { written: ['a'], skipped: [], deleted: [] },
    });
    onHealthImported(brought, request());
    onHealthImported(brought, request());
    onHealthImported(brought, request('2026-12-15T08:00:00.000Z'));
    expect(getHealthState().lastCounts).toEqual({ nights: 4, weights: 0, workouts: 2 });
  });

  it('reads the 28 days again after a refused import, and ignores answers after "Desconectar"', () => {
    connectHealthState('apple_health', TYPES);
    updateHealthState({ anchors: { sleep: 'a', workouts: 'b' } });
    onHealthRejected();
    expect(getHealthState().anchors).toBeNull();

    updateHealthState({ anchors: { sleep: 'a', workouts: 'b' } });
    disconnectHealthState();
    expect(getHealthState()).toMatchObject({ platform: null, anchors: null, held: [] });
    onHealthImported(
      response({ weights: { written: [], skipped: [], held: [held('2026-12-12', 76)] } }),
      request(),
    );
    expect(getHealthState().held).toEqual([]);
  });

  it('starts a new connection from zero but keeps the discarded weights (D4)', () => {
    connectHealthState('apple_health', TYPES);
    settleHeldWeight(held('2026-12-10', 80), true);
    updateHealthState({ anchors: { sleep: 'a' }, lastSyncAt: RECORDED });
    disconnectHealthState();
    connectHealthState('apple_health', { ...TYPES, weight: false });
    expect(getHealthState()).toMatchObject({
      platform: 'apple_health',
      weightRead: false,
      anchors: null,
      lastSyncAt: null,
      discarded: ['2026-12-10|80'],
    });
  });
});
