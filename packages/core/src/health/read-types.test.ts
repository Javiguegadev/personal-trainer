import type { HealthImportRequest, HealthMetricsResponse, SafetyFlag } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  allowedHealthImport,
  healthReadTypes,
  visibleHealthMetrics,
  zoneMaxHeartRate,
} from './read-types';

const reader = (safetyFlags: SafetyFlag[] = [], birthDate = '1986-05-10') => ({
  safetyFlags,
  birthDate,
  today: '2026-12-29',
});
const minor = reader([], '2008-12-30');
const metrics = {
  distanceM: 5000,
  avgHr: 140,
  maxHr: 170,
  zones: { seconds: [0, 0, 600, 600, 0], estimatedMaxHr: 180 },
};
const request: HealthImportRequest = {
  platform: 'apple_health',
  sleep: [],
  weights: [],
  workouts: [
    {
      externalId: 'run',
      localDate: '2026-12-28',
      startedAt: '2026-12-28T17:00:00.000Z',
      minutes: 30,
      kind: 'cardio',
      activity: 'running',
      name: null,
      originName: null,
      metrics,
    },
  ],
  heartDays: [{ localDate: '2026-12-28', restingHr: 52, hrv: null }],
  deletedWorkoutIds: [],
  recordedAt: '2026-12-29T08:00:00.000Z',
  today: '2026-12-29',
};

describe('healthReadTypes (spec 040 AC1)', () => {
  it('reads everything for an adult', () => {
    expect(healthReadTypes(reader())).toEqual({ weight: true, heart: true, distance: true });
  });
  it('reads no heart data under 18, until the birthday', () => {
    expect(healthReadTypes(minor)).toEqual({ weight: true, heart: false, distance: true });
    expect(healthReadTypes(reader([], '2008-12-29')).heart).toBe(true);
    expect(healthReadTypes(reader(['teen_limited'])).heart).toBe(false);
  });
  it('reads no weight, heart data or distance with ed_soft_stop', () => {
    const none = { weight: false, heart: false, distance: false };
    expect(healthReadTypes(reader(['ed_soft_stop']))).toEqual(none);
  });
});

describe('zoneMaxHeartRate (spec 040 AC11)', () => {
  it('is the estimate of the age, and none in a pregnancy, under 18 or without heart data', () => {
    expect(zoneMaxHeartRate(reader())).toBe(180);
    for (const r of [reader(['pregnancy']), minor, reader(['ed_soft_stop'])])
      expect(zoneMaxHeartRate(r)).toBeNull();
  });
});

describe('allowedHealthImport (spec 040 AC20)', () => {
  it('leaves an adult request as it is', () => {
    expect(allowedHealthImport(request, reader())).toEqual(request);
  });
  it('keeps only the distance under 18, and nothing with ed_soft_stop', () => {
    const teen = allowedHealthImport(request, minor);
    expect(teen.heartDays).toBeUndefined();
    const quiet = { distanceM: 5000, avgHr: null, maxHr: null, zones: null };
    expect(teen.workouts[0]!.metrics).toEqual(quiet);
    const soft = allowedHealthImport(request, reader(['ed_soft_stop']));
    expect(soft.heartDays).toBeUndefined();
    expect(soft.workouts[0]).not.toHaveProperty('metrics');
  });
  it('leaves out the days before the 18th birthday', () => {
    const allowed = allowedHealthImport(request, reader([], '2008-12-29'));
    expect(allowed.heartDays).toEqual([]);
    expect(allowed.workouts[0]!.metrics).toMatchObject({ distanceM: 5000, avgHr: null });
  });
  it('drops only the zones in a pregnancy', () => {
    const allowed = allowedHealthImport(request, reader(['pregnancy']));
    expect(allowed.workouts[0]!.metrics).toEqual({ ...metrics, zones: null });
    expect(allowed.heartDays).toEqual(request.heartDays);
  });
});

describe('visibleHealthMetrics (spec 040 Safety)', () => {
  const night = {
    startedAt: '2026-12-27T23:00:00.000Z',
    endedAt: '2026-12-28T06:00:00.000Z',
    phases: null,
  };
  const day = {
    localDate: '2026-12-28',
    platform: 'apple_health' as const,
    night,
    restingHr: 52,
    hrv: null,
  };
  const stored: HealthMetricsResponse = {
    days: [day, { ...day, localDate: '2026-12-27', night: null }],
    workouts: [
      {
        ...metrics,
        workoutId: '7b1c1f0e-4a51-4c5e-9f0a-2f4c5b6d7e8f',
        localDate: '2026-12-28',
        platform: 'apple_health',
      },
    ],
  };
  it('hides the heart values and the distance with ed_soft_stop, and keeps the nights', () => {
    expect(visibleHealthMetrics(stored, reader())).toEqual(stored);
    expect(visibleHealthMetrics(stored, reader(['ed_soft_stop']))).toEqual({
      days: [{ ...day, restingHr: null }],
      workouts: [],
    });
  });
});
