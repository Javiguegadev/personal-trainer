import {
  ApiErrorSchema,
  CONSENT_VERSION,
  CheckinListResponseSchema,
  ExportResponseSchema,
  HealthImportedDeleteResponseSchema,
  HealthImportResponseSchema,
  HealthMetricsResponseSchema,
  MeResponseSchema,
  WeightListResponseSchema,
  WeightSaveResponseSchema,
  WorkoutLogResponseSchema,
  type HealthImportRequest,
  type HealthWorkout,
} from '@pt/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, TODAY, USER_ID, createTestApp } from '../../test/fakes';
import { profileInput } from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

/** Device time `seconds` after the server clock of the tests. */
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

/** Consent + a stored profile: 35-year-old woman, 165 cm, 70 kg (logged today), goal "lose". */
async function onboard(app = t) {
  await app.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
  expect((await app.call('PUT', '/me/profile', profileInput())).status).toBe(200);
}

const workout = (overrides: Partial<HealthWorkout> = {}): HealthWorkout => ({
  externalId: 'hk-run-1',
  localDate: '2026-11-09',
  startedAt: '2026-11-09T07:00:00.000Z',
  minutes: 42,
  kind: 'cardio',
  activity: 'running',
  name: null,
  originName: 'Garmin Connect',
  ...overrides,
});

const request = (overrides: Partial<HealthImportRequest> = {}): HealthImportRequest => ({
  platform: 'apple_health',
  sleep: [],
  weights: [],
  workouts: [],
  deletedWorkoutIds: [],
  recordedAt: at(60),
  today: TODAY,
  ...overrides,
});

async function sync(body: HealthImportRequest, app = t) {
  const res = await app.call('POST', '/me/health/import', body);
  expect(res.status).toBe(200);
  return HealthImportResponseSchema.parse(await res.json());
}

const checkins = async () =>
  CheckinListResponseSchema.parse(
    await (await t.call('GET', `/me/checkins?from=2026-10-01&to=${TODAY}`)).json(),
  ).checkins;
const weights = async () =>
  WeightListResponseSchema.parse(
    await (await t.call('GET', `/me/weights?from=2026-10-01&to=2026-11-12`)).json(),
  ).entries;
const workouts = async () =>
  WorkoutLogResponseSchema.parse(
    await (await t.call('GET', `/me/workouts?from=2026-10-01&to=${TODAY}`)).json(),
  ).workouts;
const me = async (app = t) => MeResponseSchema.parse(await (await app.call('GET', '/me')).json());

const checkinBody = (overrides: Record<string, unknown> = {}) => ({
  sleepMinutes: 420,
  stress: 'normal',
  workShift: null,
  shiftStartMinute: null,
  shiftEndMinute: null,
  recordedAt: at(120),
  today: TODAY,
  ...overrides,
});

const ROUTES = [
  ['POST', '/me/health/import', request()],
  ['GET', `/me/health/metrics?from=${TODAY}&to=${TODAY}`, undefined],
  ['DELETE', `/me/health/imported?today=${TODAY}`, undefined],
] as const;

describe('health import: auth, consent and validation (spec 027 AC17)', () => {
  it.each(ROUTES)('%s %s without a token → 401', async (method, path, body) => {
    const res = await t.call(method, path, body, null);
    expect(res.status).toBe(401);
    expect((await errorOf(res)).code).toBe('unauthorized');
  });

  it.each(ROUTES)('%s %s without the current consent → 403', async (method, path, body) => {
    const res = await t.call(method, path, body);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it.each(ROUTES)('%s %s before there is a profile → 400', async (method, path, body) => {
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    const res = await t.call(method, path, body);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
  });

  it('rejects an invalid or over-limit body, an implausible today and days out of range', async () => {
    await onboard();
    const bad: [unknown, Record<string, string>?][] = [
      [{ ...request(), platform: 'fitbit' }],
      [request({ sleep: [{ localDate: TODAY, minutes: 100, endedAt: at(0) }] })],
      [
        request({
          sleep: [
            { localDate: TODAY, minutes: 420, endedAt: at(0) },
            { localDate: TODAY, minutes: 400, endedAt: at(0) },
          ],
        }),
      ],
      [
        request({
          workouts: Array.from({ length: 201 }, (_, i) => workout({ externalId: `w${i}` })),
        }),
      ],
      [request({ today: '2026-11-20' }), { today: 'implausible' }],
      [
        request({ weights: [{ localDate: '2026-11-12', weightKg: 70, measuredAt: at(0) }] }),
        { 'weights.0.localDate': 'in_future' },
      ],
      [
        request({ workouts: [workout({ localDate: '2026-10-10' })] }),
        { 'workouts.0.localDate': 'too_old' },
      ],
    ];
    for (const [body, fields] of bad) {
      const res = await t.call('POST', '/me/health/import', body);
      expect(res.status).toBe(400);
      const error = await errorOf(res);
      expect(error.code).toBe('validation_error');
      if (fields) expect(error.fields).toEqual(fields);
    }
    expect((await t.call('DELETE', '/me/health/imported?today=2026-11-20')).status).toBe(400);
  });
});

describe('POST /me/health/import: sleep (AC8, AC9)', () => {
  beforeEach(() => onboard());

  it('writes an imported sleep on a day without a check-in, and only the sleep', async () => {
    const res = await sync(
      request({ sleep: [{ localDate: TODAY, minutes: 402, endedAt: '2026-11-11T06:30:00.000Z' }] }),
    );
    expect(res.sleep).toEqual({ written: [TODAY], skipped: [] });
    expect(await checkins()).toEqual([
      {
        localDate: TODAY,
        sleepMinutes: 402,
        stress: null,
        workShift: null,
        shiftStartMinute: null,
        shiftEndMinute: null,
        source: 'health_import',
        recordedAt: '2026-11-11T06:30:00.000Z',
      },
    ]);
  });

  it('never replaces a typed sleep nor writes a deleted check-in; replaces an imported one', async () => {
    await t.call('PUT', '/me/checkins/2026-11-09', checkinBody());
    await t.call('DELETE', `/me/checkins/2026-11-08?recordedAt=${at(10)}&today=${TODAY}`);
    await sync(request({ sleep: [{ localDate: TODAY, minutes: 402, endedAt: at(-3600) }] }));
    const res = await sync(
      request({
        sleep: [
          { localDate: '2026-11-08', minutes: 400, endedAt: at(-80000) },
          { localDate: '2026-11-09', minutes: 380, endedAt: at(-70000) },
          { localDate: TODAY, minutes: 415, endedAt: at(-3600) },
        ],
      }),
    );
    expect(res.sleep).toEqual({ written: [TODAY], skipped: ['2026-11-08', '2026-11-09'] });
    const list = await checkins();
    expect(list.map((c) => [c.localDate, c.sleepMinutes, c.source])).toEqual([
      ['2026-11-09', 420, 'manual'],
      [TODAY, 415, 'health_import'],
    ]);
  });

  it('keeps the source when the card is saved without touching the imported sleep (D2)', async () => {
    await sync(request({ sleep: [{ localDate: TODAY, minutes: 402, endedAt: at(-3600) }] }));
    const kept = await t.call(
      'PUT',
      `/me/checkins/${TODAY}`,
      checkinBody({ sleepMinutes: 402, sleepSource: 'health_import' }),
    );
    expect(kept.status).toBe(200);
    expect((await checkins())[0]).toMatchObject({
      sleepMinutes: 402,
      stress: 'normal',
      source: 'health_import',
    });

    // A chip's value is the user's, whatever the client says.
    await t.call(
      'PUT',
      `/me/checkins/${TODAY}`,
      checkinBody({ sleepMinutes: 420, sleepSource: 'health_import', recordedAt: at(200) }),
    );
    expect((await checkins())[0]).toMatchObject({ sleepMinutes: 420, source: 'manual' });
    // From then on the import leaves the day alone.
    const res = await sync(
      request({ sleep: [{ localDate: TODAY, minutes: 390, endedAt: at(-3600) }] }),
    );
    expect(res.sleep.skipped).toEqual([TODAY]);
  });

  it('an answered check-in keeps the stress and the shift when a newer import changes the sleep', async () => {
    await sync(request({ sleep: [{ localDate: TODAY, minutes: 402, endedAt: at(-3600) }] }));
    await t.call(
      'PUT',
      `/me/checkins/${TODAY}`,
      checkinBody({ sleepMinutes: 402, stress: 'high', sleepSource: 'health_import' }),
    );
    await sync(request({ sleep: [{ localDate: TODAY, minutes: 430, endedAt: at(-3000) }] }));
    expect((await checkins())[0]).toMatchObject({
      sleepMinutes: 430,
      stress: 'high',
      source: 'health_import',
    });
  });
});

describe('POST /me/health/import: weight (AC10–AC12)', () => {
  beforeEach(() => onboard());

  it('writes a day without a weight, holds one 3 % away, never replaces a typed one', async () => {
    const res = await sync(
      request({
        weights: [
          { localDate: '2026-11-05', weightKg: 70.4, measuredAt: '2026-11-05T06:00:00.000Z' },
          { localDate: '2026-11-07', weightKg: 74, measuredAt: '2026-11-07T06:00:00.000Z' },
          { localDate: TODAY, weightKg: 69.5, measuredAt: '2026-11-11T06:00:00.000Z' },
        ],
      }),
    );
    expect(res.weights).toEqual({
      written: ['2026-11-05'],
      skipped: [TODAY],
      held: [
        {
          localDate: '2026-11-07',
          weightKg: 74,
          measuredAt: '2026-11-07T06:00:00.000Z',
          previousKg: 70.4,
        },
      ],
    });
    expect(res.weightsIgnored).toBe(false);
    expect((await weights()).map((w) => [w.localDate, w.weightKg, w.source])).toEqual([
      ['2026-11-05', 70.4, 'health_import'],
      [TODAY, 70, 'manual'],
    ]);
  });

  it('"Añadir" saves a held weight as imported through the weight route (AC11)', async () => {
    const res = await t.call('PUT', '/me/weights/2026-11-07', {
      weightKg: 74,
      source: 'health_import',
      recordedAt: at(30),
      today: TODAY,
    });
    expect(WeightSaveResponseSchema.parse(await res.json()).entry).toMatchObject({
      weightKg: 74,
      source: 'health_import',
    });
  });

  it('the profile and the targets follow a latest imported weight as after a typed one (AC12)', async () => {
    const typed = await createTestApp();
    await onboard(typed);
    const tomorrow = '2026-11-12';
    const viaWeight = WeightSaveResponseSchema.parse(
      await (
        await typed.call('PUT', `/me/weights/${tomorrow}`, {
          weightKg: 69,
          recordedAt: at(30),
          today: tomorrow,
        })
      ).json(),
    );
    const res = await sync(
      request({
        today: tomorrow,
        weights: [{ localDate: tomorrow, weightKg: 69, measuredAt: at(30) }],
      }),
    );
    expect(res.weights.written).toEqual([tomorrow]);
    expect(res.targetsChange).toEqual(viaWeight.targetsChange);
    expect((await me()).profile!.weightKg).toBe(69);
    expect((await me()).targets).toEqual((await me(typed)).targets);
  });

  it('ignores every imported weight with ed_soft_stop and says so (AC10)', async () => {
    t.store.rows(USER_ID).profile!.safetyFlags = ['ed_soft_stop'];
    const res = await sync(
      request({ weights: [{ localDate: '2026-11-05', weightKg: 70.4, measuredAt: at(-500000) }] }),
    );
    expect(res.weights).toEqual({ written: [], skipped: ['2026-11-05'], held: [] });
    expect(res.weightsIgnored).toBe(true);
    expect((await weights()).map((w) => w.localDate)).toEqual([TODAY]);
  });
});

describe('POST /me/health/import: workouts (AC14–AC16)', () => {
  beforeEach(() => onboard());

  it('stores imported workouts as activities with their origin, once (AC14, AC17)', async () => {
    const body = request({
      workouts: [
        workout(),
        workout({
          externalId: 'hk-swim-1',
          startedAt: '2026-11-10T18:00:00.000Z',
          localDate: '2026-11-10',
          kind: 'cardio',
          activity: 'swimming',
          originName: null,
        }),
      ],
    });
    const first = await sync(body);
    expect(first.workouts).toEqual({
      written: ['hk-run-1', 'hk-swim-1'],
      skipped: [],
      deleted: [],
    });
    const list = await workouts();
    expect(
      list.map((w) => [w.localDate, w.activity, w.inputMethod, w.importPlatform, w.originName]),
    ).toEqual([
      ['2026-11-10', 'swimming', 'health_import', 'apple_health', null],
      ['2026-11-09', 'running', 'health_import', 'apple_health', 'Garmin Connect'],
    ]);

    const again = await sync(body);
    expect(again.workouts).toEqual({
      written: [],
      skipped: ['hk-run-1', 'hk-swim-1'],
      deleted: [],
    });
    expect(await workouts()).toEqual(list);
  });

  it('skips a workout the user logged, and a copy from another app (AC14)', async () => {
    const id = crypto.randomUUID();
    await t.call('PUT', `/me/workouts/${id}`, {
      kind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 40,
      inputMethod: 'activity',
      localDate: '2026-11-09',
      startedAt: '2026-11-09T07:05:00.000Z',
      sessionRpe: null,
      recordedAt: at(0),
      today: TODAY,
    });
    const res = await sync(
      request({
        workouts: [
          workout(),
          workout({
            externalId: 'hk-ride-1',
            localDate: '2026-11-10',
            startedAt: '2026-11-10T17:00:00.000Z',
            minutes: 60,
            activity: 'cycling',
          }),
          workout({
            externalId: 'hk-ride-2',
            localDate: '2026-11-10',
            startedAt: '2026-11-10T17:02:00.000Z',
            minutes: 58,
            activity: 'cycling',
            originName: 'Strava',
          }),
        ],
      }),
    );
    expect(res.workouts).toEqual({
      written: ['hk-ride-1'],
      skipped: ['hk-run-1', 'hk-ride-2'],
      deleted: [],
    });
  });

  it('never imports again a workout the user deleted (AC14)', async () => {
    await sync(request({ workouts: [workout()] }));
    const [imported] = await workouts();
    await t.call('DELETE', `/me/workouts/${imported!.id}?recordedAt=${at(100)}`);
    const res = await sync(request({ workouts: [workout()] }));
    expect(res.workouts.skipped).toEqual(['hk-run-1']);
    expect(await workouts()).toEqual([]);
  });

  it('a store deletion removes only a copy the user never edited (AC15, AC16)', async () => {
    await sync(
      request({
        workouts: [
          workout(),
          workout({
            externalId: 'hk-run-2',
            localDate: '2026-11-10',
            startedAt: '2026-11-10T07:00:00.000Z',
          }),
        ],
      }),
    );
    const edited = (await workouts()).find((w) => w.localDate === '2026-11-10')!;
    await t.call('PUT', `/me/workouts/${edited.id}`, {
      kind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 50,
      inputMethod: 'activity',
      localDate: edited.localDate,
      startedAt: edited.startedAt,
      sessionRpe: 6,
      recordedAt: at(100),
      today: TODAY,
    });
    const res = await sync(request({ deletedWorkoutIds: ['hk-run-1', 'hk-run-2', 'unknown'] }));
    expect(res.workouts.deleted).toEqual(['hk-run-1']);
    const list = await workouts();
    expect(list.map((w) => [w.id, w.minutes, w.inputMethod, w.importPlatform])).toEqual([
      [edited.id, 50, 'activity', 'apple_health'],
    ]);
  });
});

describe('DELETE /me/health/imported (AC6, D7)', () => {
  beforeEach(() => onboard());

  it('removes imported weights and workouts, clears imported sleep and starts from zero', async () => {
    const body = request({
      today: '2026-11-12',
      sleep: [
        { localDate: '2026-11-10', minutes: 400, endedAt: at(-90000) },
        { localDate: TODAY, minutes: 402, endedAt: at(-3600) },
      ],
      weights: [{ localDate: '2026-11-12', weightKg: 69, measuredAt: at(30) }],
      workouts: [workout()],
    });
    await sync(body);
    await t.call(
      'PUT',
      `/me/checkins/${TODAY}`,
      checkinBody({ sleepMinutes: 402, stress: 'high', sleepSource: 'health_import' }),
    );
    expect((await me()).profile!.weightKg).toBe(69);

    const res = await t.call('DELETE', '/me/health/imported?today=2026-11-12');
    expect(res.status).toBe(200);
    const removed = HealthImportedDeleteResponseSchema.parse(await res.json());
    expect(removed).toMatchObject({ sleepDays: 2, weights: 1, workouts: 1 });
    expect(removed.targetsChange).not.toBeNull();

    expect(await checkins()).toEqual([
      expect.objectContaining({
        localDate: TODAY,
        sleepMinutes: null,
        stress: 'high',
        source: 'manual',
      }),
    ]);
    expect((await weights()).map((w) => [w.localDate, w.source])).toEqual([[TODAY, 'manual']]);
    expect(await workouts()).toEqual([]);
    // The profile follows the weight log (spec 003 AC9).
    expect((await me()).profile!.weightKg).toBe(70);

    // Connecting again reads the same data again.
    const again = await sync(body);
    expect(again.sleep.written).toEqual(['2026-11-10']);
    expect(again.workouts.written).toEqual(['hk-run-1']);
    expect(again.weights.written).toEqual(['2026-11-12']);
  });

  it('also forgets the imported workouts the user deleted, and keeps the ones they edited', async () => {
    await sync(
      request({
        workouts: [
          workout(),
          workout({
            externalId: 'hk-run-2',
            localDate: '2026-11-10',
            startedAt: '2026-11-10T07:00:00.000Z',
          }),
        ],
      }),
    );
    const [second, first] = await workouts();
    await t.call('DELETE', `/me/workouts/${first!.id}?recordedAt=${at(100)}`);
    await t.call('PUT', `/me/workouts/${second!.id}`, {
      kind: 'cardio',
      activity: 'running',
      name: null,
      minutes: 50,
      inputMethod: 'activity',
      localDate: second!.localDate,
      startedAt: second!.startedAt,
      sessionRpe: null,
      recordedAt: at(100),
      today: TODAY,
    });
    const removed = HealthImportedDeleteResponseSchema.parse(
      await (await t.call('DELETE', `/me/health/imported?today=${TODAY}`)).json(),
    );
    expect(removed).toEqual({ sleepDays: 0, weights: 0, workouts: 0, targetsChange: null });
    expect((await workouts()).map((w) => w.id)).toEqual([second!.id]);
    const res = await sync(request({ workouts: [workout()] }));
    expect(res.workouts.written).toEqual(['hk-run-1']);
  });
});

describe('export (AC18)', () => {
  it('carries the source of weights and check-ins, and the platform, origin and store id of workouts', async () => {
    await onboard();
    await sync(
      request({
        sleep: [{ localDate: TODAY, minutes: 402, endedAt: at(-3600) }],
        weights: [{ localDate: '2026-11-05', weightKg: 70.4, measuredAt: at(-500000) }],
        workouts: [workout()],
      }),
    );
    const data = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(data.weights.map((w) => [w.localDate, w.source])).toEqual([
      ['2026-11-05', 'health_import'],
      [TODAY, 'manual'],
    ]);
    expect(data.checkins.map((c) => c.source)).toEqual(['health_import']);
    expect(data.workouts).toEqual([
      expect.objectContaining({
        inputMethod: 'health_import',
        importPlatform: 'apple_health',
        originName: 'Garmin Connect',
        externalId: 'hk-run-1',
      }),
    ]);
  });
});

describe('domain review fixes (D17, D18, D21)', () => {
  beforeEach(() => onboard());

  it('compares a weight with the latest one before it, whatever its age, or the profile', async () => {
    t.store.rows(USER_ID).weights = [];
    const res = await sync(
      request({ weights: [{ localDate: '2026-11-05', weightKg: 58, measuredAt: at(-500000) }] }),
    );
    expect(res.weights.held).toEqual([
      { localDate: '2026-11-05', weightKg: 58, measuredAt: at(-500000), previousKg: 70 },
    ]);
  });

  it('holds every imported weight of a minor', async () => {
    t.store.rows(USER_ID).profile!.safetyFlags = ['teen_limited'];
    const res = await sync(
      request({ weights: [{ localDate: '2026-11-05', weightKg: 70.2, measuredAt: at(-500000) }] }),
    );
    expect(res.weights.written).toEqual([]);
    expect(res.weights.held.map((h) => h.weightKg)).toEqual([70.2]);
  });

  it('the weight route ignores an imported weight with ed_soft_stop (AC10)', async () => {
    t.store.rows(USER_ID).profile!.safetyFlags = ['ed_soft_stop'];
    const res = await t.call('PUT', '/me/weights/2026-11-07', {
      weightKg: 74,
      source: 'health_import',
      recordedAt: at(30),
      today: TODAY,
    });
    expect(res.status).toBe(200);
    expect(WeightSaveResponseSchema.parse(await res.json())).toEqual({
      entry: null,
      targetsChange: null,
    });
    expect((await weights()).map((w) => w.localDate)).toEqual([TODAY]);
  });

  it('imported workouts and weights do not keep the streak alive', async () => {
    await sync(
      request({
        weights: [{ localDate: '2026-11-05', weightKg: 70.4, measuredAt: at(-500000) }],
        workouts: [workout()],
      }),
    );
    expect(await t.store.listLoggedDays(USER_ID, '2026-11-01', TODAY)).toEqual([TODAY]);
  });

  it('imports stop at 6 a day and never block the user’s own 10', async () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      workout({
        externalId: `hk-walk-${i}`,
        localDate: '2026-11-10',
        startedAt: `2026-11-10T${String(8 + i).padStart(2, '0')}:00:00.000Z`,
        minutes: 15,
        activity: 'walking',
      }),
    );
    const res = await sync(request({ workouts: many }));
    expect(res.workouts.written).toHaveLength(6);
    for (let i = 0; i < 10; i++) {
      const own = await t.call('PUT', `/me/workouts/${crypto.randomUUID()}`, {
        kind: 'other',
        activity: 'other',
        name: null,
        minutes: 20,
        inputMethod: 'activity',
        localDate: '2026-11-10',
        startedAt: `2026-11-10T${String(i).padStart(2, '0')}:30:00.000Z`,
        sessionRpe: null,
        recordedAt: at(i),
        today: TODAY,
      });
      expect(own.status).toBe(200);
    }
  });

  it('a check-in the user saves replaces an import-only one, whatever its device time', async () => {
    await sync(request({ sleep: [{ localDate: TODAY, minutes: 402, endedAt: at(-600) }] }));
    const res = await t.call(
      'PUT',
      `/me/checkins/${TODAY}`,
      checkinBody({ sleepMinutes: 420, recordedAt: at(-3600) }),
    );
    expect(res.status).toBe(200);
    expect((await checkins())[0]).toMatchObject({
      sleepMinutes: 420,
      stress: 'normal',
      source: 'manual',
    });
  });
});

describe('nights, heart values and workout metrics (spec 040)', () => {
  beforeEach(() => onboard());

  const night = {
    startedAt: '2026-11-10T22:40:00.000Z',
    endedAt: '2026-11-11T06:00:00.000Z',
    phases: {
      lightMinutes: 240,
      deepMinutes: 60,
      remMinutes: 100,
      awakeMinutes: 12,
      awakenings: 1,
    },
  };
  const sleep = [{ localDate: TODAY, minutes: 400, endedAt: night.endedAt, night }];
  const heartDays = [
    { localDate: TODAY, restingHr: 52, hrv: { ms: 48.3, method: 'sdnn' as const } },
  ];
  const metrics = {
    distanceM: 8000,
    avgHr: 145,
    maxHr: 172,
    zones: { seconds: [0, 300, 1200, 900, 60], estimatedMaxHr: 184 },
  };
  const full = () => request({ sleep, heartDays, workouts: [workout({ metrics })] });
  const read = async (app = t) =>
    HealthMetricsResponseSchema.parse(
      await (await app.call('GET', `/me/health/metrics?from=2026-11-01&to=${TODAY}`)).json(),
    );
  const withFlag = (flag: 'ed_soft_stop' | 'pregnancy') => {
    t.store.rows(USER_ID).profile!.safetyFlags = [flag];
  };

  it('stores them once and gives them back; 0.3.0 sends none and still imports (AC20)', async () => {
    const first = await sync(full());
    expect(first.metrics).toEqual({ days: [TODAY], workouts: ['hk-run-1'] });
    const [run] = await workouts();
    expect(await read()).toEqual({
      days: [{ ...heartDays[0], platform: 'apple_health', night }],
      workouts: [
        { ...metrics, workoutId: run!.id, localDate: '2026-11-09', platform: 'apple_health' },
      ],
    });
    expect((await sync(full())).metrics).toEqual({ days: [], workouts: [] });
    const old = await sync(
      request({
        workouts: [
          workout({
            externalId: 'hk-2',
            startedAt: '2026-11-08T07:00:00.000Z',
            localDate: '2026-11-08',
          }),
        ],
      }),
    );
    expect(old.workouts.written).toEqual(['hk-2']);
    expect((await read()).workouts).toHaveLength(1);
  });

  it('refuses a range over 92 days or backwards', async () => {
    for (const range of ['from=2026-08-01&to=2026-11-11', 'from=2026-11-11&to=2026-11-10'])
      expect((await t.call('GET', `/me/health/metrics?${range}`)).status).toBe(400);
  });

  it('keeps them out of the check-ins and the training log (ADR 010)', async () => {
    await sync(full());
    const text = JSON.stringify([await checkins(), await workouts()]);
    expect(text).not.toMatch(/restingHr|hrv|avgHr|maxHr|zones|distanceM|phases/);
  });

  it('keeps a typed sleep and the night beside it; deleting the check-in deletes it (AC7)', async () => {
    await t.call('PUT', `/me/checkins/${TODAY}`, checkinBody());
    await sync(full());
    expect((await checkins())[0]!.sleepMinutes).toBe(420);
    expect((await read()).days[0]!.night).toEqual(night);
    await t.call(
      'DELETE',
      `/me/checkins/${TODAY}?recordedAt=${encodeURIComponent(at(300))}&today=${TODAY}`,
    );
    expect((await read()).days).toEqual([]);
    expect((await sync(full())).metrics.days).toEqual([]);
  });

  it('ignores the heart values and the distance with ed_soft_stop, and hides the stored ones (AC20)', async () => {
    await sync(full());
    withFlag('ed_soft_stop');
    const hidden = await read();
    expect(hidden.days).toEqual([
      { localDate: TODAY, platform: 'apple_health', night, restingHr: null, hrv: null },
    ]);
    expect(hidden.workouts).toEqual([]);
    const next = request({ heartDays: [{ ...heartDays[0]!, restingHr: 70 }] });
    expect((await sync(next)).metrics.days).toEqual([]);
  });

  it('shows no zones in a pregnancy', async () => {
    await sync(full());
    withFlag('pregnancy');
    expect((await read()).workouts[0]).toMatchObject({ avgHr: 145, zones: null });
  });

  it('exports them, and "Borrar los datos importados" removes them from edited workouts too (AC18, AC19)', async () => {
    await sync(full());
    const [run] = await workouts();
    const { id, ...rest } = run!;
    const edited = await t.call('PUT', `/me/workouts/${id}`, {
      ...rest,
      inputMethod: 'activity',
      sessionRpe: 6,
      recordedAt: at(400),
      today: TODAY,
    });
    expect(edited.status).toBe(200);
    expect((await read()).workouts).toHaveLength(1);
    const data = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(data.healthMetrics.days).toHaveLength(1);
    expect(data.healthMetrics.workouts).toHaveLength(1);
    await t.call('DELETE', `/me/health/imported?today=${TODAY}`);
    expect(await read()).toEqual({ days: [], workouts: [] });
    expect((await workouts()).map((w) => w.id)).toEqual([id]);
  });

  it('forgets the metrics of a workout the user deletes', async () => {
    await sync(full());
    const [run] = await workouts();
    await t.call('DELETE', `/me/workouts/${run!.id}?recordedAt=${encodeURIComponent(at(400))}`);
    expect((await read()).workouts).toEqual([]);
    expect((await sync(full())).metrics.workouts).toEqual([]);
  });
});
