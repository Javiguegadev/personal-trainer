import { describe, expect, it } from 'vitest';
import { CheckinUpsertRequestSchema } from './checkin';
import { CONSENT_VERSION } from './consent-version';
import {
  HEALTH_IMPORT_LIMITS,
  HealthImportRequestSchema,
  HealthImportResponseSchema,
  type HealthImportRequest,
  type HealthWorkout,
} from './health-import';
import { HealthMetricsQuerySchema } from './health-import';
import { ExportResponseSchema } from './privacy';
import { WorkoutInputMethodSchema, WorkoutSchema, WorkoutUpsertRequestSchema } from './training';
import { WeightEntrySchema, WeightUpsertRequestSchema } from './weight';

const workout: HealthWorkout = {
  externalId: 'B2C5F1E0-1A2B-4C3D-8E9F-001122334455',
  localDate: '2026-12-15',
  startedAt: '2026-12-15T18:00:00.000+01:00',
  minutes: 45,
  kind: 'cardio',
  activity: 'running',
  name: null,
  originName: 'Garmin Connect',
};

const request: HealthImportRequest = {
  platform: 'apple_health',
  sleep: [{ localDate: '2026-12-16', minutes: 402, endedAt: '2026-12-16T07:10:00.000+01:00' }],
  weights: [
    { localDate: '2026-12-16', weightKg: 72.4, measuredAt: '2026-12-16T07:20:00.000+01:00' },
  ],
  workouts: [workout],
  deletedWorkoutIds: [],
  recordedAt: '2026-12-16T08:00:00.000+01:00',
  today: '2026-12-16',
};

describe('health import contracts (spec 027)', () => {
  it('accepts a summarised sync', () => {
    expect(HealthImportRequestSchema.safeParse(request).success).toBe(true);
  });

  it('accepts main sleeps of 180–960 min only, never 0 (AC7)', () => {
    for (const minutes of [180, 402, 960]) {
      const sleep = [{ ...request.sleep[0]!, minutes }];
      expect(HealthImportRequestSchema.safeParse({ ...request, sleep }).success).toBe(true);
    }
    for (const minutes of [0, 179, 961, 400.5]) {
      const sleep = [{ ...request.sleep[0]!, minutes }];
      expect(HealthImportRequestSchema.safeParse({ ...request, sleep }).success).toBe(false);
    }
  });

  it('accepts weights of 30–300 kg only (AC10)', () => {
    for (const weightKg of [29.9, 300.1]) {
      const weights = [{ ...request.weights[0]!, weightKg }];
      expect(HealthImportRequestSchema.safeParse({ ...request, weights }).success).toBe(false);
    }
  });

  it('accepts workouts of 5–600 min as activities, never a gym session (AC13)', () => {
    for (const minutes of [4, 601]) {
      const workouts = [{ ...workout, minutes }];
      expect(HealthImportRequestSchema.safeParse({ ...request, workouts }).success).toBe(false);
    }
    const gym = [{ ...workout, kind: 'gym' }];
    expect(HealthImportRequestSchema.safeParse({ ...request, workouts: gym }).success).toBe(false);
  });

  it('refuses over-limit bodies (AC17)', () => {
    const day = (i: number) => `2026-11-${String(i + 1).padStart(2, '0')}`;
    const sleep = Array.from({ length: HEALTH_IMPORT_LIMITS.sleepDaysMax + 1 }, (_, i) => ({
      localDate: i < 30 ? day(i) : `2026-12-0${i - 29}`,
      minutes: 400,
      endedAt: '2026-12-01T07:00:00.000+01:00',
    }));
    expect(HealthImportRequestSchema.safeParse({ ...request, sleep }).success).toBe(false);
    const workouts = Array.from({ length: HEALTH_IMPORT_LIMITS.workoutsMax + 1 }, (_, i) => ({
      ...workout,
      externalId: `w-${i}`,
    }));
    expect(HealthImportRequestSchema.safeParse({ ...request, workouts }).success).toBe(false);
    const deletedWorkoutIds = Array.from(
      { length: HEALTH_IMPORT_LIMITS.deletedWorkoutIdsMax + 1 },
      (_, i) => `w-${i}`,
    );
    expect(HealthImportRequestSchema.safeParse({ ...request, deletedWorkoutIds }).success).toBe(
      false,
    );
    const longId = 'x'.repeat(HEALTH_IMPORT_LIMITS.externalIdMax + 1);
    expect(
      HealthImportRequestSchema.safeParse({
        ...request,
        workouts: [{ ...workout, externalId: longId }],
      }).success,
    ).toBe(false);
  });

  it('refuses a day or a store id sent twice', () => {
    const sleep = [request.sleep[0]!, { ...request.sleep[0]!, minutes: 300 }];
    const twice = HealthImportRequestSchema.safeParse({ ...request, sleep });
    expect(twice.success).toBe(false);
    expect(twice.error?.issues[0]?.path).toEqual(['sleep', 1]);
    const workouts = [workout, { ...workout, minutes: 30 }];
    expect(HealthImportRequestSchema.safeParse({ ...request, workouts }).success).toBe(false);
  });

  it('answers with what was written, skipped and held', () => {
    const response = {
      sleep: { written: ['2026-12-16'], skipped: [] },
      weights: {
        written: [],
        skipped: [],
        held: [{ ...request.weights[0]!, previousKg: 68 }],
      },
      workouts: { written: [workout.externalId], skipped: [], deleted: [] },
      metrics: { days: ['2026-12-16'], workouts: [workout.externalId] },
      weightsIgnored: false,
      targetsChange: null,
    };
    expect(HealthImportResponseSchema.safeParse(response).success).toBe(true);
  });
});

describe('sources on the existing records (spec 027)', () => {
  it('marks a weight entry with its source; a typed weight is manual by default (AC11, AC12)', () => {
    const entry = { localDate: '2026-12-16', weightKg: 72.4, recordedAt: request.recordedAt };
    expect(WeightEntrySchema.safeParse({ ...entry, source: 'health_import' }).success).toBe(true);
    expect(WeightEntrySchema.safeParse(entry).success).toBe(false);
    const upsert = WeightUpsertRequestSchema.parse({
      weightKg: 72.4,
      recordedAt: request.recordedAt,
      today: '2026-12-16',
    });
    expect(upsert.source).toBe('manual');
  });

  it('lets the check-in say its sleep is still the imported one (AC9)', () => {
    const body = {
      sleepMinutes: 402,
      stress: 'normal',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: request.recordedAt,
      today: '2026-12-16',
    };
    expect(CheckinUpsertRequestSchema.parse(body).sleepSource).toBe('manual');
    const kept = CheckinUpsertRequestSchema.parse({ ...body, sleepSource: 'health_import' });
    expect(kept.sleepSource).toBe('health_import');
  });

  it('knows imported workouts, but the workout route never writes one (AC15)', () => {
    expect(WorkoutInputMethodSchema.safeParse('health_import').success).toBe(true);
    const put = {
      kind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 45,
      inputMethod: 'health_import',
      localDate: '2026-12-15',
      startedAt: workout.startedAt,
      sessionRpe: null,
      recordedAt: request.recordedAt,
      today: '2026-12-16',
    };
    expect(WorkoutUpsertRequestSchema.safeParse(put).success).toBe(false);
    expect(WorkoutUpsertRequestSchema.safeParse({ ...put, inputMethod: 'activity' }).success).toBe(
      true,
    );
    expect(WorkoutSchema.shape.importPlatform.safeParse('health_connect').success).toBe(true);
    expect(WorkoutSchema.shape.originName.safeParse(null).success).toBe(true);
  });

  it('exports the store id of each workout (AC18)', () => {
    const exported = ExportResponseSchema.shape.workouts.element;
    expect(exported.shape.externalId.safeParse(workout.externalId).success).toBe(true);
  });

  it('raises the consent version: the text names sleep, weight and workouts read (AC18)', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v24');
  });
});

describe('sleep phases, heart values and distance (spec 040)', () => {
  const night = {
    startedAt: '2026-12-15T23:50:00.000+01:00',
    endedAt: '2026-12-16T07:10:00.000+01:00',
    phases: { lightMinutes: 240, deepMinutes: 70, remMinutes: 92, awakeMinutes: 18, awakenings: 2 },
  };
  const metrics = {
    distanceM: 8200,
    avgHr: 148,
    maxHr: 176,
    zones: { seconds: [120, 300, 900, 1200, 180], estimatedMaxHr: 184 },
  };
  const heartDay = {
    localDate: '2026-12-16',
    restingHr: 52,
    hrv: { ms: 48.5, method: 'sdnn' as const },
  };
  const full = {
    ...request,
    sleep: [{ ...request.sleep[0]!, night }],
    workouts: [{ ...workout, metrics }],
    heartDays: [heartDay],
  };
  const ok = (body: unknown) => HealthImportRequestSchema.safeParse(body).success;

  it('accepts the new values, and a body of version 0.3.0 without them (AC20)', () => {
    expect(ok(full)).toBe(true);
    expect(ok(request)).toBe(true);
    expect(
      ok({ ...full, sleep: [{ ...request.sleep[0]!, night: { ...night, phases: null } }] }),
    ).toBe(true);
  });

  it('refuses values out of range (AC8, AC10)', () => {
    for (const bad of [{ restingHr: 24 }, { restingHr: 151 }, { hrv: { ms: 301, method: 'sdnn' } }])
      expect(ok({ ...full, heartDays: [{ ...heartDay, ...bad }] })).toBe(false);
    for (const bad of [
      { avgHr: 29 },
      { maxHr: 241 },
      { distanceM: 0 },
      { zones: { ...metrics.zones, seconds: [1, 2, 3, 4] } },
    ])
      expect(ok({ ...full, workouts: [{ ...workout, metrics: { ...metrics, ...bad } }] })).toBe(
        false,
      );
  });

  it('refuses a night that ends before it starts, and a heart day sent twice', () => {
    const backwards = { ...night, endedAt: night.startedAt };
    expect(ok({ ...full, sleep: [{ ...request.sleep[0]!, night: backwards }] })).toBe(false);
    expect(ok({ ...full, heartDays: [heartDay, heartDay] })).toBe(false);
  });

  it('reads 92 days of metrics at most', () => {
    const query = (from: string, to: string) =>
      HealthMetricsQuerySchema.safeParse({ from, to }).success;
    expect(query('2026-12-16', '2026-12-16')).toBe(true);
    expect(query('2026-10-01', '2026-12-31')).toBe(true);
    expect(query('2026-09-30', '2026-12-31')).toBe(false);
    expect(query('2026-12-17', '2026-12-16')).toBe(false);
  });

  it('keeps them out of the workouts and check-ins, which the AI and professionals read (ADR 010)', () => {
    const keys = [
      ...Object.keys(WorkoutSchema.shape),
      ...Object.keys(ExportResponseSchema.shape.checkins.element.shape),
    ];
    expect(keys.filter((key) => /hr|heart|zone|distanceM|night|phase|metrics/.test(key))).toEqual(
      [],
    );
  });
});
