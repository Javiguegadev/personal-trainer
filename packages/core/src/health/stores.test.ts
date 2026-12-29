import { describe, expect, it } from 'vitest';
import {
  healthConnectOriginName,
  healthConnectSleepSamples,
  healthKitOriginName,
  healthKitSleepPhase,
  healthKitSleepStage,
  healthKitWorkoutMinutes,
} from './stores';

describe('healthKitSleepStage (spec 027 AC7, review: stages mapped explicitly)', () => {
  it('maps every asleep value, in bed and awake', () => {
    // inBed 0, asleepUnspecified 1, awake 2, asleepCore 3, asleepDeep 4, asleepREM 5.
    expect(healthKitSleepStage(0)).toBe('in_bed');
    for (const value of [1, 3, 4, 5]) expect(healthKitSleepStage(value)).toBe('asleep');
    expect(healthKitSleepStage(2)).toBe('awake');
  });

  it('says the phase of core, deep and REM sleep only (spec 040 AC5)', () => {
    expect([0, 1, 2, 3, 4, 5].map(healthKitSleepPhase)).toEqual([
      undefined,
      undefined,
      undefined,
      'light',
      'deep',
      'rem',
    ]);
  });

  it('ignores a value it does not know', () => {
    expect(healthKitSleepStage(6)).toBeNull();
    expect(healthKitSleepStage(-1)).toBeNull();
  });
});

describe('healthConnectSleepSamples (spec 027 AC7)', () => {
  const session = { startTime: '2026-12-15T22:30:00.000Z', endTime: '2026-12-16T06:30:00.000Z' };

  it('counts a session without stages as time in bed', () => {
    expect(healthConnectSleepSamples(session)).toEqual([
      { start: session.startTime, end: session.endTime, stage: 'in_bed' },
    ]);
  });

  it('maps the stages: sleeping, light, deep and REM are asleep; awake and out of bed are not', () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 15, 22 + h)).toISOString();
    const stages = [
      { startTime: at(0), endTime: at(1), stage: 2 }, // sleeping
      { startTime: at(1), endTime: at(2), stage: 4 }, // light
      { startTime: at(2), endTime: at(3), stage: 5 }, // deep
      { startTime: at(3), endTime: at(4), stage: 6 }, // REM
      { startTime: at(4), endTime: at(5), stage: 1 }, // awake
      { startTime: at(5), endTime: at(6), stage: 3 }, // out of bed
      { startTime: at(6), endTime: at(7), stage: 7 }, // awake in bed
      { startTime: at(7), endTime: at(8), stage: 0 }, // unknown
    ];
    expect(healthConnectSleepSamples({ ...session, stages })).toEqual([
      { start: session.startTime, end: session.endTime, stage: 'in_bed' },
      { start: at(0), end: at(1), stage: 'asleep' },
      { start: at(1), end: at(2), stage: 'asleep', phase: 'light' },
      { start: at(2), end: at(3), stage: 'asleep', phase: 'deep' },
      { start: at(3), end: at(4), stage: 'asleep', phase: 'rem' },
      { start: at(4), end: at(5), stage: 'awake' },
      { start: at(5), end: at(6), stage: 'awake' },
      { start: at(6), end: at(7), stage: 'awake' },
    ]);
  });
});

describe('healthKitWorkoutMinutes', () => {
  it('reads the duration in seconds, minutes or hours', () => {
    expect(healthKitWorkoutMinutes({ quantity: 2700, unit: 's' })).toBe(45);
    expect(healthKitWorkoutMinutes({ quantity: 45, unit: 'min' })).toBe(45);
    expect(healthKitWorkoutMinutes({ quantity: 1.5, unit: 'hr' })).toBe(90);
  });

  it('gives null for a unit it does not know or a missing duration, so start and end decide', () => {
    expect(healthKitWorkoutMinutes({ quantity: 1, unit: 'd' })).toBeNull();
    expect(healthKitWorkoutMinutes(undefined)).toBeNull();
    expect(healthKitWorkoutMinutes({ quantity: Number.NaN, unit: 's' })).toBeNull();
  });
});

describe('healthKitOriginName (spec 027 AC15)', () => {
  it("keeps an app's name", () => {
    expect(
      healthKitOriginName({
        name: 'Garmin Connect',
        bundleIdentifier: 'com.garmin.connect.mobile',
        productType: 'iPhone15,2',
      }),
    ).toBe('Garmin Connect');
  });

  it("never keeps the name of the user's own Apple device, which often carries their name", () => {
    expect(
      healthKitOriginName({
        name: 'Apple Watch de Javi',
        bundleIdentifier: 'com.apple.health.8C1F3E2A',
        productType: 'Watch7,1',
      }),
    ).toBe('Apple Watch');
    expect(
      healthKitOriginName({
        name: 'iPhone de Javi',
        bundleIdentifier: 'com.apple.health.4D2B',
        productType: 'iPhone15,2',
      }),
    ).toBe('iPhone');
    expect(
      healthKitOriginName({ name: 'Báscula', bundleIdentifier: 'com.apple.Health' }),
    ).toBeNull();
  });

  it('gives null for an empty name', () => {
    expect(healthKitOriginName({ name: '  ', bundleIdentifier: 'com.example.app' })).toBeNull();
  });
});

describe('healthConnectOriginName (spec 027 AC15)', () => {
  it('names the apps it knows by their package', () => {
    expect(healthConnectOriginName('com.garmin.android.apps.connectmobile')).toBe('Garmin Connect');
    expect(healthConnectOriginName('com.strava')).toBe('Strava');
    expect(healthConnectOriginName('com.sec.android.app.shealth')).toBe('Samsung Health');
    expect(healthConnectOriginName('com.google.android.apps.fitness')).toBe('Google Fit');
  });

  it('names no app for a package it does not know, or Health Connect itself', () => {
    expect(healthConnectOriginName('com.example.unknown')).toBeNull();
    expect(healthConnectOriginName('com.google.android.apps.healthdata')).toBeNull();
    expect(healthConnectOriginName(undefined)).toBeNull();
  });
});
