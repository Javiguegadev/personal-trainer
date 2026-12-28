import type { HealthImportRequest } from '@pt/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HealthFakeConfig, HealthFakeControl } from './fakeHealthStore';
import type { HealthStore } from './types';

const memory = new Map<string, string>();
vi.mock('../storage', () => ({
  storage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  },
}));

let store: HealthStore | null = null;
vi.mock('./source', () => ({ loadHealthStore: () => Promise.resolve(store) }));

const { fakeHealthStore } = await import('./fakeHealthStore');
const { connectHealth, disconnectHealth, runHealthSync } = await import('./sync');
const { getHealthState, setHealthUser, updateHealthState } = await import('./state');

const globals = globalThis as { __ptHealthFake?: HealthFakeConfig; __ptHealth?: HealthFakeControl };

const TODAY = new Date().toISOString().slice(0, 10);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

let sent: HealthImportRequest[] = [];
const input = (hideWeight = false) => ({
  today: TODAY,
  clock: { dayStartMinute: 0, timeZone: 'UTC' },
  hideWeight,
  nameOf: (key: string) => key,
  send: (request: HealthImportRequest) => {
    sent.push(request);
  },
});

function fake(config: HealthFakeConfig = {}): HealthFakeControl {
  globals.__ptHealthFake = config;
  store = fakeHealthStore();
  return globals.__ptHealth!;
}

describe('health sync (spec 027 AC3, AC4, AC6)', () => {
  beforeEach(() => {
    memory.clear();
    sent = [];
    setHealthUser(null);
    setHealthUser('user-1');
  });

  it('connects, asks only to read, and reads the 28 days at once', async () => {
    const health = fake();
    health.addSleep({ start: hoursAgo(12), end: hoursAgo(4), stage: 'asleep' });
    health.addWeight({ measuredAt: hoursAgo(3), kg: 72.4 });
    expect(await connectHealth(input())).toBe('connected');
    expect(health.permissionRequests).toEqual([{ weight: true }]);
    expect(health.reads).toEqual(['full']);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.sleep).toHaveLength(1);
    expect(sent[0]!.weights[0]!.weightKg).toBe(72.4);
    expect(getHealthState()).toMatchObject({ platform: 'apple_health', weightRead: true });
    expect(getHealthState().anchors).not.toBeNull();
    expect(getHealthState().lastSyncAt).not.toBeNull();
  });

  it('neither asks for nor reads weight under ed_soft_stop', async () => {
    const health = fake();
    health.addWeight({ measuredAt: hoursAgo(3), kg: 72.4 });
    await connectHealth(input(true));
    expect(health.permissionRequests).toEqual([{ weight: false }]);
    expect(sent).toEqual([]);
  });

  it('stays disconnected when Health Connect grants nothing', async () => {
    fake({ platform: 'health_connect', permission: false });
    expect(await connectHealth(input())).toBe('denied');
    expect(getHealthState().platform).toBeNull();
  });

  it('says unavailable without a store (web, Expo Go)', async () => {
    store = null;
    expect(await connectHealth(input())).toBe('unavailable');
  });

  it('then reads only what changed, as whole days, at most every 15 min on the foreground', async () => {
    const health = fake();
    await connectHealth(input());
    expect(await runHealthSync({ ...input(), reason: 'foreground' })).toBe('skipped');

    health.addWorkout({
      externalId: 'w1',
      type: 37,
      startedAt: hoursAgo(2),
      endedAt: hoursAgo(1),
      minutes: 60,
      originName: 'Strava',
    });
    health.deleteWorkout('w0');
    expect(await runHealthSync({ ...input(), reason: 'refresh' })).toBe('synced');
    expect(health.reads).toEqual(['full', 'changes', 'full']);
    expect(sent.at(-1)!.workouts.map((w) => w.externalId)).toEqual(['w1']);
    expect(sent.at(-1)!.deletedWorkoutIds).toEqual(['w0']);

    // Nothing changed: nothing is read again or sent.
    const before = sent.length;
    await runHealthSync({ ...input(), reason: 'refresh' });
    expect(health.reads.at(-1)).toBe('changes');
    expect(sent).toHaveLength(before);
  });

  it('finds the nights of a permission given after connecting: with "Leer ahora", and once a day (D33)', async () => {
    const health = fake();
    await connectHealth(input());
    expect(getHealthState().lastFound).toEqual({ nights: 0, weights: 0, workouts: 0 });
    // HealthKit reports no change for older samples: only a full read sees them.
    health.allowSleepLater({ start: hoursAgo(12), end: hoursAgo(4), stage: 'asleep' });
    health.deleteWorkout('w0');
    await runHealthSync({ ...input(), reason: 'full' });
    expect(sent.at(-1)!.sleep).toHaveLength(1);
    // A full read keeps what the store deleted since the last one (AC16).
    expect(sent.at(-1)!.deletedWorkoutIds).toEqual(['w0']);
    expect(getHealthState().lastFound?.nights).toBe(1);

    const before = sent.length;
    await runHealthSync({ ...input(), reason: 'refresh' });
    expect(sent).toHaveLength(before);
    updateHealthState({ lastFullAt: hoursAgo(25) });
    await runHealthSync({ ...input(), reason: 'refresh' });
    expect(sent).toHaveLength(before + 1);
  });

  it('reads the 28 days again after a lost anchor or an expired token', async () => {
    const health = fake();
    await connectHealth(input());
    health.expireAnchors();
    await runHealthSync({ ...input(), reason: 'refresh' });
    expect(health.reads).toEqual(['full', 'full']);
  });

  it('keeps the anchors when the store does not answer, so the next sync reads the same changes', async () => {
    const health = fake();
    await connectHealth(input());
    const anchors = getHealthState().anchors;
    health.failNextRead();
    expect(await runHealthSync({ ...input(), reason: 'refresh' })).toBe('failed');
    expect(getHealthState().anchors).toEqual(anchors);
  });

  it('notes a permission taken away in Health Connect (AC5)', async () => {
    const health = fake({ platform: 'health_connect' });
    await connectHealth(input());
    health.removePermission();
    await runHealthSync({ ...input(), reason: 'refresh' });
    expect(getHealthState().permissionRemoved).toBe(true);
  });

  it('reads nothing after "Desconectar" and gives Health Connect its permissions back (AC6)', async () => {
    const health = fake({ platform: 'health_connect' });
    await connectHealth(input());
    await disconnectHealth();
    expect(health.revoked).toBe(true);
    expect(getHealthState()).toMatchObject({ platform: null, anchors: null });
    expect(await runHealthSync({ ...input(), reason: 'refresh' })).toBe('skipped');
  });

  it('skips a sync whose store is not the connected one', async () => {
    fake({ platform: 'health_connect' });
    updateHealthState({ platform: 'apple_health' });
    expect(await runHealthSync({ ...input(), reason: 'refresh' })).toBe('skipped');
  });
});
