import { HEALTH_IMPORT_LIMITS, HealthImportRequestSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { buildHealthImportRequests, type HealthStoreRead } from './request';
import type { RawHealthWorkout } from './workouts';

const clock = { dayStartMinute: 0, timeZone: 'Europe/Madrid' };
const base = {
  platform: 'apple_health' as const,
  today: '2026-12-16',
  recordedAt: '2026-12-16T08:00:00.000Z',
  clock,
  nameOf: (key: string) => `name:${key}`,
};

/** A night from 23:00 to 07:00 in Madrid that ends on `day`. */
const night = (day: string) => {
  const end = new Date(`${day}T06:00:00.000Z`);
  return {
    start: new Date(end.getTime() - 8 * 3_600_000).toISOString(),
    end: end.toISOString(),
    stage: 'asleep' as const,
  };
};

const run = (id: string, startedAt: string, minutes = 40): RawHealthWorkout => ({
  externalId: id,
  type: 37, // HealthKit running
  startedAt,
  endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
  minutes,
  originName: null,
});

const read = (overrides: Partial<HealthStoreRead> = {}): HealthStoreRead => ({
  sleep: [night('2026-12-14'), night('2026-12-15'), night('2026-12-16')],
  weights: [
    { measuredAt: '2026-12-15T07:00:00.000Z', kg: 72.34 },
    { measuredAt: '2026-12-15T19:00:00.000Z', kg: 73.1 },
    { measuredAt: '2026-12-16T07:00:00.000Z', kg: 72.2 },
  ],
  workouts: [run('w1', '2026-12-14T17:00:00.000Z'), run('w2', '2026-12-15T17:00:00.000Z')],
  ...overrides,
});

describe('buildHealthImportRequests (spec 027 AC4, AC7, AC10, AC13)', () => {
  it('summarises the samples of the days from `firstDay` to today into one valid request', () => {
    const requests = buildHealthImportRequests({
      ...base,
      read: read(),
      firstDay: '2026-12-15',
      deletedWorkoutIds: ['gone'],
    });
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(HealthImportRequestSchema.safeParse(request).success).toBe(true);
    expect(request).toMatchObject({
      platform: 'apple_health',
      today: '2026-12-16',
      recordedAt: '2026-12-16T08:00:00.000Z',
      deletedWorkoutIds: ['gone'],
    });
    expect(request!.sleep.map((d) => d.localDate)).toEqual(['2026-12-15', '2026-12-16']);
    expect(request!.sleep[0]!.minutes).toBe(480);
    // The first reading of each day, rounded to 0.1 kg.
    expect(request!.weights.map((w) => [w.localDate, w.weightKg])).toEqual([
      ['2026-12-15', 72.3],
      ['2026-12-16', 72.2],
    ]);
    expect(request!.workouts.map((w) => w.externalId)).toEqual(['w2']);
    expect(request!.workouts[0]).toMatchObject({ kind: 'cardio', activity: 'running' });
  });

  it('sends no weight when weight was not read (ed_soft_stop, AC3)', () => {
    const [request] = buildHealthImportRequests({
      ...base,
      read: read({ weights: null }),
      firstDay: '2026-12-15',
      deletedWorkoutIds: [],
    });
    expect(request!.weights).toEqual([]);
  });

  it('sends only the deletions when nothing was read again', () => {
    const requests = buildHealthImportRequests({
      ...base,
      read: read(),
      firstDay: null,
      deletedWorkoutIds: ['gone', 'gone'],
    });
    expect(requests).toEqual([
      {
        platform: 'apple_health',
        sleep: [],
        weights: [],
        workouts: [],
        deletedWorkoutIds: ['gone'],
        recordedAt: base.recordedAt,
        today: base.today,
      },
    ]);
  });

  it('sends nothing when there is nothing to send', () => {
    expect(
      buildHealthImportRequests({
        ...base,
        read: { sleep: [], weights: [], workouts: [] },
        firstDay: '2026-12-15',
        deletedWorkoutIds: [],
      }),
    ).toEqual([]);
  });

  it('never sends a day after today, a workout twice, or a store id it cannot send', () => {
    const [request] = buildHealthImportRequests({
      ...base,
      read: read({
        sleep: [night('2026-12-17')],
        weights: [{ measuredAt: '2026-12-17T07:00:00.000Z', kg: 72 }],
        workouts: [
          run('w2', '2026-12-15T17:00:00.000Z'),
          run('w2', '2026-12-15T17:00:00.000Z'),
          run('x'.repeat(HEALTH_IMPORT_LIMITS.externalIdMax + 1), '2026-12-15T18:00:00.000Z'),
          run('later', '2026-12-17T17:00:00.000Z'),
        ],
      }),
      firstDay: '2026-12-15',
      deletedWorkoutIds: ['', 'y'.repeat(HEALTH_IMPORT_LIMITS.externalIdMax + 1)],
    });
    expect(request!.sleep).toEqual([]);
    expect(request!.weights).toEqual([]);
    expect(request!.workouts.map((w) => w.externalId)).toEqual(['w2']);
    expect(request!.deletedWorkoutIds).toEqual([]);
  });

  it('does not delete a workout the same read still has', () => {
    const [request] = buildHealthImportRequests({
      ...base,
      read: read(),
      firstDay: '2026-12-15',
      deletedWorkoutIds: ['w2', 'gone'],
    });
    expect(request!.deletedWorkoutIds).toEqual(['gone']);
  });

  it('splits more workouts or deletions than one request takes, days first', () => {
    const many = Array.from({ length: HEALTH_IMPORT_LIMITS.workoutsMax + 5 }, (_, i) =>
      run(`w${i}`, new Date(Date.UTC(2026, 11, 15, 0, i * 6)).toISOString(), 5),
    );
    const deleted = Array.from(
      { length: HEALTH_IMPORT_LIMITS.deletedWorkoutIdsMax + 1 },
      (_, i) => `d${i}`,
    );
    const requests = buildHealthImportRequests({
      ...base,
      read: read({ workouts: many }),
      firstDay: '2026-12-15',
      deletedWorkoutIds: deleted,
    });
    expect(requests).toHaveLength(2);
    for (const request of requests)
      expect(HealthImportRequestSchema.safeParse(request).success).toBe(true);
    expect(requests[0]!.sleep).toHaveLength(2);
    expect(requests[1]!.sleep).toEqual([]);
    expect(requests[1]!.weights).toEqual([]);
    expect(requests.flatMap((r) => r.workouts)).toHaveLength(many.length);
    expect(requests.flatMap((r) => r.deletedWorkoutIds)).toEqual(deleted);
    // The oldest workouts go first.
    expect(requests[0]!.workouts[0]!.externalId).toBe('w0');
  });
});

describe('the values of spec 040 in the requests', () => {
  const heart = {
    resting: [{ at: '2026-12-16T07:30:00.000Z', value: 52 }],
    hrv: { method: 'sdnn' as const, readings: [{ at: '2026-12-16T02:00:00.000Z', value: 47 }] },
  };
  const measured: RawHealthWorkout = {
    ...run('w2', '2026-12-15T17:00:00.000Z'),
    metrics: {
      distanceM: 7400,
      heart: Array.from({ length: 12 }, (_, i) => ({
        at: new Date(Date.parse('2026-12-15T17:00:00.000Z') + i * 120_000).toISOString(),
        value: 150,
      })),
    },
  };
  const build = (overrides: Partial<HealthStoreRead>, maxHr: number | null = 180) =>
    buildHealthImportRequests({
      ...base,
      read: read(overrides),
      firstDay: '2026-12-15',
      deletedWorkoutIds: [],
      maxHr,
    });

  it('sends the night, the heart values of the day and the metrics of a workout', () => {
    const [request] = build({ heart, workouts: [measured] });
    expect(HealthImportRequestSchema.safeParse(request).success).toBe(true);
    expect(request!.sleep[1]!.night).toEqual({
      startedAt: '2026-12-15T22:00:00.000Z',
      endedAt: '2026-12-16T06:00:00.000Z',
      phases: null,
    });
    expect(request!.sleep[1]).not.toHaveProperty('source');
    expect(request!.heartDays).toEqual([
      { localDate: '2026-12-16', restingHr: 52, hrv: { ms: 47, method: 'sdnn' } },
    ]);
    expect(request!.workouts[0]!.metrics).toEqual({
      distanceM: 7400,
      avgHr: 150,
      maxHr: 150,
      zones: null,
    });
  });

  it('leaves them out when they were not read, and sends a day with only heart values', () => {
    const [request] = build({});
    expect(request).not.toHaveProperty('heartDays');
    expect(request!.workouts[0]).not.toHaveProperty('metrics');
    const [alone] = build({ heart, sleep: [], weights: null, workouts: [] });
    expect(alone!.heartDays).toEqual([{ localDate: '2026-12-16', restingHr: 52, hrv: null }]);
  });
});
