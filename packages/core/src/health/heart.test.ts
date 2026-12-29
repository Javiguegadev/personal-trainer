import { describe, expect, it } from 'vitest';
import {
  estimatedMaxHeartRate,
  heartDays,
  heartRateZones,
  workoutMetrics,
  type HealthReading,
} from './heart';
import type { MainNight } from './sleep';

const clock = { dayStartMinute: 0, timeZone: 'Europe/Madrid' };
const night = (localDate: string, source?: string): MainNight => {
  const endedAt = `${localDate}T06:00:00.000Z`;
  const startedAt = new Date(Date.parse(endedAt) - 8 * 3_600_000).toISOString();
  return {
    localDate,
    minutes: 480,
    endedAt,
    night: { startedAt, endedAt, phases: null },
    ...(source ? { source } : {}),
  };
};
const r = (at: string, value: number, source?: string): HealthReading => ({ at, value, source });
const days = (input: { resting?: HealthReading[]; hrv?: HealthReading[]; nights?: MainNight[] }) =>
  heartDays({
    resting: input.resting ?? [],
    hrv: { method: 'sdnn', readings: input.hrv ?? [] },
    nights: input.nights ?? [],
    clock,
  });

describe('heartDays (spec 040 AC8, AC9)', () => {
  it('keeps the last resting heart rate of the day', () => {
    const resting = [r('2026-12-16T18:00:00Z', 53.6), r('2026-12-16T08:00:00Z', 58)];
    expect(days({ resting })).toEqual([{ localDate: '2026-12-16', restingHr: 54, hrv: null }]);
  });

  it('dates a value stamped just after midnight by the calendar, whatever the day start', () => {
    const late = heartDays({
      resting: [r('2026-12-15T23:01:00Z', 52)],
      hrv: { method: 'sdnn', readings: [] },
      nights: [],
      clock: { ...clock, dayStartMinute: 240 },
    });
    expect(late[0]!.localDate).toBe('2026-12-16');
  });

  it('drops an impossible value alone', () => {
    const resting = [r('2026-12-16T08:00:00Z', 52), r('2026-12-16T18:00:00Z', 12)];
    expect(days({ resting })[0]!.restingHr).toBe(52);
  });

  it('means the variability inside the main sleep, on the day it ends, with its method', () => {
    const hrv = [
      r('2026-12-15T23:00:00Z', 40),
      r('2026-12-16T03:00:00Z', 55.5),
      r('2026-12-16T12:00:00Z', 200),
    ];
    expect(days({ hrv, nights: [night('2026-12-16')] })).toEqual([
      { localDate: '2026-12-16', restingHr: null, hrv: { ms: 47.8, method: 'sdnn' } },
    ]);
  });

  it('gives no variability without a sleep', () => {
    expect(days({ hrv: [r('2026-12-16T03:00:00Z', 50)] })).toEqual([]);
  });

  it('never mixes sources: the one of the phases, or else the one with most readings', () => {
    const hrv = [
      r('2026-12-16T01:00:00Z', 40, 'ring'),
      r('2026-12-16T02:00:00Z', 42, 'ring'),
      r('2026-12-16T03:00:00Z', 80, 'watch'),
    ];
    expect(days({ hrv, nights: [night('2026-12-16', 'watch')] })[0]!.hrv!.ms).toBe(80);
    expect(days({ hrv, nights: [night('2026-12-16')] })[0]!.hrv!.ms).toBe(41);
    expect(days({ hrv, nights: [night('2026-12-16', 'phone')] })[0]!.hrv!.ms).toBe(41);
  });
});

/** A 20-minute workout with a reading every minute. */
const workout = {
  startedAt: '2026-12-15T17:00:00.000Z',
  endedAt: '2026-12-15T17:20:00.000Z',
  minutes: 20,
};
const every = (seconds: number, bpm: (i: number) => number, count: number, source?: string) =>
  Array.from({ length: count }, (_, i) =>
    r(new Date(Date.parse(workout.startedAt) + i * seconds * 1000).toISOString(), bpm(i), source),
  );

describe('heartRateZones (spec 040 AC11)', () => {
  it('estimates the maximum from the age', () => {
    expect(estimatedMaxHeartRate(40)).toBe(180);
    expect(estimatedMaxHeartRate(25)).toBe(191);
  });

  it('gives the seconds of each zone; under 50 % is none, over 100 % is the last', () => {
    const bpms = [89, 90, 108, 126, 144, 162, 190];
    const line = every(60, (i) => bpms[Math.min(i, 6)]!, 20);
    expect(heartRateZones(line, workout, 180)).toEqual({
      seconds: [60, 60, 60, 60, 60 + 14 * 60],
      estimatedMaxHr: 180,
    });
  });

  it('counts a reading 2 minutes at most, and gives none under 70 % of the workout', () => {
    // A reading every 200 s covers 120 of each 200: 60 %.
    expect(
      heartRateZones(
        every(200, () => 130, 6),
        workout,
        180,
      ),
    ).toBeNull();
    expect(
      heartRateZones(
        every(150, () => 130, 8),
        workout,
        180,
      )!.seconds[2],
    ).toBe(8 * 120);
  });

  it('gives none without a maximum or readings', () => {
    expect(
      heartRateZones(
        every(60, () => 130, 20),
        workout,
        null,
      ),
    ).toBeNull();
    expect(heartRateZones([], workout, 180)).toBeNull();
  });
});

describe('workoutMetrics (spec 040 AC10)', () => {
  it('means the heart rate by time, with its maximum and the distance', () => {
    const heart = [
      r('2026-12-15T17:00:00.000Z', 120),
      r('2026-12-15T17:02:00.000Z', 150),
      r('2026-12-15T17:02:30.000Z', 170),
      r('2026-12-15T16:59:00.000Z', 60),
    ];
    // 120 s at 120, 30 s at 150, 120 s at 170: enough of an 8 min workout, too little for zones.
    const short = { ...workout, endedAt: '2026-12-15T17:08:00.000Z', minutes: 8 };
    expect(workoutMetrics({ distanceM: 4012.6, heart }, short, 180)).toEqual({
      distanceM: 4013,
      avgHr: 146,
      maxHr: 170,
      zones: null,
    });
  });

  it('takes one source, not a mix of two', () => {
    const heart = [...every(60, () => 150, 20, 'watch'), ...every(60, () => 90, 5, 'phone')];
    expect(workoutMetrics({ distanceM: null, heart }, workout, 180)!.avgHr).toBe(150);
  });

  it('takes the source that covers most of the workout, not the one with most readings', () => {
    const strap = every(1, () => 110, 300, 'strap');
    const watch = every(60, () => 150, 20, 'watch');
    const metrics = workoutMetrics({ distanceM: null, heart: [...strap, ...watch] }, workout, 180);
    expect(metrics).toMatchObject({ avgHr: 150, zones: { seconds: [0, 0, 0, 1200, 0] } });
  });

  it('gives no average or maximum from readings of under half of the workout', () => {
    expect(
      workoutMetrics({ distanceM: null, heart: every(60, () => 95, 1) }, workout, 180),
    ).toBeNull();
    const heart = [r('2026-12-15T17:00:00.000Z', 95)];
    expect(workoutMetrics({ distanceM: 3000, heart }, workout, 180)).toEqual({
      distanceM: 3000,
      avgHr: null,
      maxHr: null,
      zones: null,
    });
  });

  it('gives no zones when the readings go on through the pauses', () => {
    const paused = { ...workout, minutes: 12 };
    const metrics = workoutMetrics(
      { distanceM: null, heart: every(60, () => 130, 20) },
      paused,
      180,
    );
    expect(metrics).toMatchObject({ avgHr: 130, zones: null });
  });

  it('is null without any value, and drops an impossible distance', () => {
    expect(workoutMetrics({ distanceM: null, heart: [] }, workout, 180)).toBeNull();
    expect(workoutMetrics({ distanceM: 0, heart: [] }, workout, 180)).toBeNull();
    expect(workoutMetrics({ distanceM: 2_000_000, heart: [] }, workout, 180)).toBeNull();
  });
});
