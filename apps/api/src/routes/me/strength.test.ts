import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ExportResponseSchema,
  StrengthComparisonSchema,
  StrengthStandingResponseSchema,
  type Profile,
  type Quantiles,
  type SafetyFlag,
  type StrengthReference,
  type Workout,
} from '@pt/contracts';
import { addDays, blendedPercentile, cohortQuantiles } from '@pt/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EXERCISE,
  NOW,
  TODAY,
  USER_ID,
  createTestApp,
  exerciseCatalogFixture,
  profileInput,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let t: TestApp;

/** A second weight lift of the catalog, without a reference. */
const CURL = 'e1000000-0000-4000-8000-000000000005';
/** An exercise of the user's own. */
const OWN = 'e2000000-0000-4000-8000-000000000001';
/** The bench press reference of men 30–39 (the user's band) and of men 18–29. */
const BENCH_MEN: Quantiles = { '10': 0.6, '50': 1, '90': 1.4 };
const BENCH_MEN_YOUNG: Quantiles = { '10': 0.7, '50': 1.1, '90': 1.5 };

beforeEach(async () => {
  t = await createTestApp();
  const catalog = exerciseCatalogFixture();
  t.store.exerciseCatalog = [
    ...catalog,
    {
      ...catalog[0]!,
      id: CURL,
      key: 'curl-barra',
      nameEs: 'Curl con barra',
      nameEn: 'Barbell curl',
      primaryMuscles: ['biceps'],
    },
  ];
  t.store.strength.references = [
    reference('male', '30-39', BENCH_MEN),
    reference('male', '18-29', BENCH_MEN_YOUNG),
    reference('female', '30-39', { '10': 0.3, '50': 0.55, '90': 0.85 }),
  ];
});

function reference(
  sex: StrengthReference['sex'],
  ageBand: StrengthReference['ageBand'],
  quantiles: Quantiles,
): StrengthReference {
  return {
    exerciseId: EXERCISE.bench,
    sex,
    ageBand,
    quantiles,
    anchorExerciseId: null,
    ratio: null,
    approximate: false,
  };
}

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

async function consent(token?: string) {
  await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, token);
}

/** A man of 35, 80 kg (the weight log has 80 kg today). */
async function withProfile(over: Parameters<typeof profileInput>[0] = {}) {
  await consent();
  const res = await t.call(
    'PUT',
    '/me/profile',
    profileInput({
      sex: 'male',
      heightCm: 180,
      weightKg: 80,
      targetWeightKg: null,
      goal: 'maintain',
      ...over,
    }),
  );
  expect(res.status).toBe(200);
}

let workoutCount = 0;
/** A workout of one exercise: each set `[kg, reps]`. */
function workout(
  localDate: string,
  exerciseId: string,
  sets: readonly (readonly [number, number])[],
  tracking: Workout['exercises'][number]['tracking'] = 'weight_reps',
): Workout & { deleted: boolean } {
  workoutCount++;
  return {
    id: `c0000000-0000-4000-8000-${String(workoutCount).padStart(12, '0')}`,
    localDate,
    kind: 'gym',
    activity: null,
    name: null,
    startedAt: `${localDate}T10:00:00.000Z`,
    minutes: 60,
    sessionRpe: null,
    inputMethod: 'live',
    programSessionId: null,
    plannedWorkoutId: null,
    importPlatform: null,
    originName: null,
    exercises: [
      {
        exerciseId,
        label: 'x',
        tracking,
        sets: sets.map(([weightKg, reps], i) => ({
          setNumber: i + 1,
          weightKg,
          reps,
          durationS: null,
          distanceM: null,
          restS: null,
        })),
      },
    ],
    recordedAt: `${localDate}T11:00:00.000Z`,
    deleted: false,
  };
}

function log(userId: string, ...workouts: (Workout & { deleted: boolean })[]) {
  t.store.rows(userId).workouts.push(...workouts);
}

/** The user's bench press: 100 kg × 1 (the best) and 90 kg × 3 (99 kg estimated). */
function logBench(userId = USER_ID) {
  log(
    userId,
    workout('2026-11-01', EXERCISE.bench, [[100, 1]]),
    workout('2026-11-05', EXERCISE.bench, [[90, 3]]),
  );
}

async function standing(today = TODAY, locale = 'es') {
  const res = await t.call('GET', `/me/strength/standing?today=${today}&locale=${locale}`);
  expect(res.status).toBe(200);
  return StrengthStandingResponseSchema.parse(await res.json());
}

let userCount = 0;
interface OtherUser {
  sex?: Profile['sex'];
  birthDate?: string;
  weightKg?: number;
  flags?: SafetyFlag[];
  consentVersion?: string | null;
  compare?: boolean;
  group?: 'female' | 'male' | null;
  synthetic?: boolean;
  /** Bench sessions, each one set of `ratio × weightKg` × 1. */
  sessions?: number;
  ratio?: number;
}

/** Another user straight into the fake store, with a bench press at `ratio` × their weight. */
function addUser(over: OtherUser = {}): string {
  userCount++;
  const id = `d0000000-0000-4000-8000-${String(userCount).padStart(12, '0')}`;
  const own = t.store.rows(USER_ID).profile!;
  const weightKg = over.weightKg ?? 80;
  const rows = t.store.rows(id);
  rows.profile = {
    ...structuredClone(own),
    sex: over.sex ?? 'male',
    birthDate: over.birthDate ?? '1990-01-01',
    weightKg,
    safetyFlags: over.flags ?? [],
  };
  const version = over.consentVersion === undefined ? CONSENT_VERSION : over.consentVersion;
  if (version !== null) {
    rows.consents.push({
      kind: 'health_data',
      version,
      grantedAt: NOW.toISOString(),
      revokedAt: null,
    });
  }
  t.store.strength.comparisons.set(id, {
    enabled: over.compare ?? true,
    group: over.group ?? null,
  });
  if (over.synthetic) t.store.strength.synthetic.add(id);
  const kg = Math.round((over.ratio ?? 1) * weightKg * 2) / 2;
  for (let i = 0; i < (over.sessions ?? 2); i++) {
    log(id, workout(addDays('2026-10-01', i), EXERCISE.bench, [[kg, 1]]));
  }
  return id;
}

describe('strength: auth and consent (spec 024 AC14)', () => {
  const ROUTES = [
    ['GET', `/me/strength/standing?today=${TODAY}`, undefined],
    ['PUT', '/me/strength/comparison', { enabled: false }],
  ] as const;

  it.each(ROUTES)('%s %s without a token → 401', async (method, path, payload) => {
    const res = await t.call(method, path, payload, null);
    expect(res.status).toBe(401);
    expect((await errorOf(res)).code).toBe('unauthorized');
  });

  it.each(ROUTES)('%s %s without consent → 403', async (method, path, payload) => {
    const res = await t.call(method, path, payload);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it('listed in the OpenAPI document', async () => {
    const doc = (await (await t.app.request('/openapi.json')).json()) as {
      paths: Record<string, unknown>;
    };
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining(['/me/strength/standing', '/me/strength/comparison']),
    );
  });
});

describe('GET /me/strength/standing (spec 024 AC6, AC7, AC9, AC10, AC12)', () => {
  it('needs a profile and a plausible day', async () => {
    await consent();
    let res = await t.call('GET', `/me/strength/standing?today=${TODAY}`);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
    await withProfile();
    res = await t.call('GET', `/me/strength/standing?today=${addDays(TODAY, 3)}`);
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ today: 'implausible' });
    res = await t.call('GET', '/me/strength/standing');
    expect(res.status).toBe(400);
  });

  it('ranks a lift against the reference of the user’s sex and age band', async () => {
    await withProfile();
    logBench();
    const result = await standing();
    expect(result.status).toBe('on');
    expect(result.group).toBe('male');
    expect(result.comparison).toEqual({ enabled: true, group: null });
    expect(result.computedAt).toBe(NOW.toISOString());
    expect(result.lifts).toHaveLength(1);
    const bench = result.lifts[0]!;
    // 100 / 80 = 1.25: between 1.0 (P50) and 1.4 (P90) on a log scale → 76.5 → 77.
    expect(bench).toMatchObject({
      exerciseId: EXERCISE.bench,
      name: 'Press de banca',
      bestE1rmKg: 100,
      bestDate: '2026-11-01',
      bestSet: { weightKg: 100, reps: 1 },
      bodyWeightKg: 80,
      ratio: 1.25,
      percentile: { value: 77, bound: 'exact' },
      approximate: false,
      anchor: null,
      league: 'platinum',
      maxRatio: expect.closeTo(2.1, 6),
      cohort: { n: 0, appWeight: 0 },
      reason: null,
      implausibleSet: false,
    });
    expect(bench.table).toEqual([
      { ratio: 0.6, percentile: 10 },
      { ratio: 1, percentile: 50 },
      { ratio: 1.4, percentile: 90 },
    ]);
    expect(result.overall).toEqual({
      league: 'platinum',
      percentile: 77,
      exerciseIds: [EXERCISE.bench],
    });
    expect((await standing(TODAY, 'en')).lifts[0]!.name).toBe('Bench press');
  });

  it('gives the reasons of the lifts without a percentile, and skips the rest', async () => {
    await withProfile();
    t.store.customExercises.push({
      exercise: { ...exerciseCatalogFixture()[0]!, id: OWN, origin: 'user', nameEs: 'Mi press' },
      ownerId: USER_ID,
      recordedAt: NOW.toISOString(),
      deletedAt: null,
    });
    log(
      USER_ID,
      workout('2026-11-02', CURL, [[40, 8]]),
      workout('2026-11-03', OWN, [[50, 5]]),
      // Reps-only and time exercises, sets of more than 10 reps and sets older than 365 days: none.
      workout('2026-11-04', EXERCISE.pullUp, [[0, 10]], 'reps'),
      workout('2026-11-04', EXERCISE.bench, [[60, 15]]),
      workout(addDays(TODAY, -365), EXERCISE.bench, [[100, 5]]),
    );
    const result = await standing();
    expect(result.lifts.map((l) => [l.name, l.percentile, l.league, l.reason])).toEqual([
      ['Curl con barra', null, null, 'not_enough_data'],
      ['Mi press', null, null, 'no_reference'],
    ]);
    expect(result.overall).toBeNull();
    // A user's own exercise never reaches a cohort.
    const cohorts = t.store.strength.saves.map((s) => s.cohort.exerciseId);
    expect(cohorts).toContain(CURL);
    expect(cohorts).not.toContain(OWN);
  });

  it('leaves a set above the plausibility bound out of the ranking (Safety, M1)', async () => {
    await withProfile();
    logBench();
    // 200 / 80 = 2.5 > 1.5 × 1.4 = 2.1.
    log(USER_ID, workout('2026-11-08', EXERCISE.bench, [[200, 1]]));
    const bench = (await standing()).lifts[0]!;
    expect(bench).toMatchObject({ ratio: 1.25, implausibleSet: true, reason: null });
    expect(bench.percentile?.value).toBe(77);
  });

  it('uses the profile weight when the weight log has nothing within 30 days', async () => {
    await withProfile();
    t.store.rows(USER_ID).weights = [];
    t.store.rows(USER_ID).profile!.weightKg = 100;
    logBench();
    expect((await standing()).lifts[0]).toMatchObject({ bodyWeightKg: 100, ratio: 1 });
  });
});

describe('the statuses without comparisons (spec 024 AC5, AC13, D5, D10)', () => {
  it.each([
    [['ed_soft_stop'], 'ed_soft_stop'],
    [['low_bmi'], 'low_bmi'],
    [['low_target_bmi'], 'low_bmi'],
    [['pregnancy'], 'pregnancy'],
  ] as const)('%j → %s, with no lift and no cohort computed', async (flags, status) => {
    await withProfile();
    logBench();
    t.store.rows(USER_ID).profile!.safetyFlags = [...flags];
    const result = await standing();
    expect(result).toMatchObject({ status, group: null, overall: null, lifts: [] });
    expect(t.store.strength.saves).toEqual([]);
  });

  it('a user under 18 → teen', async () => {
    await withProfile({ birthDate: '2009-06-01' });
    logBench();
    expect(await standing()).toMatchObject({ status: 'teen', lifts: [] });
  });

  it('comparisons off → off; sex `other` without a group → choose_group, then the group chosen', async () => {
    await withProfile();
    logBench();
    let res = await t.call('PUT', '/me/strength/comparison', { enabled: false });
    expect(res.status).toBe(200);
    expect(StrengthComparisonSchema.parse(await res.json())).toEqual({
      enabled: false,
      group: null,
    });
    expect(await standing()).toMatchObject({ status: 'off', lifts: [], overall: null });

    t.store.rows(USER_ID).profile!.sex = 'other';
    res = await t.call('PUT', '/me/strength/comparison', { enabled: true });
    expect(res.status).toBe(200);
    expect(await standing()).toMatchObject({ status: 'choose_group', group: null, lifts: [] });

    res = await t.call('PUT', '/me/strength/comparison', { enabled: true, group: 'female' });
    expect(StrengthComparisonSchema.parse(await res.json())).toEqual({
      enabled: true,
      group: 'female',
    });
    // Left out, the group stays.
    res = await t.call('PUT', '/me/strength/comparison', { enabled: true });
    expect(StrengthComparisonSchema.parse(await res.json()).group).toBe('female');
    const result = await standing();
    expect(result.status).toBe('on');
    expect(result.group).toBe('female');
    // 1.25 is above the women's highest point (0.85): "más del 90 %".
    expect(result.lifts[0]!.percentile).toEqual({ value: 90, bound: 'above' });
  });
});

describe('PUT /me/strength/comparison (spec 024 AC13, D5)', () => {
  it('needs a profile, a valid body, and takes a group only from sex `other`', async () => {
    await consent();
    let res = await t.call('PUT', '/me/strength/comparison', { enabled: true });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ profile: 'required' });
    await withProfile();
    res = await t.call('PUT', '/me/strength/comparison', { enabled: 'yes' });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('validation_error');
    res = await t.call('PUT', '/me/strength/comparison', { enabled: true, group: 'other' });
    expect(res.status).toBe(400);
    res = await t.call('PUT', '/me/strength/comparison', { enabled: true, group: 'female' });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).fields).toEqual({ group: 'not_allowed' });
    res = await t.call('PUT', '/me/strength/comparison', { enabled: true, group: null });
    expect(res.status).toBe(200);
  });

  it('is in the export (AC14), null without a profile', async () => {
    await consent();
    let exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.strengthComparison).toBeNull();
    await withProfile();
    await t.call('PUT', '/me/strength/comparison', { enabled: false });
    exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.strengthComparison).toEqual({ enabled: false, group: null });
  });
});

describe('the cohorts (spec 024 AC8, AC14, D9)', () => {
  /** 60 men of the app, ratios 0.80 to 1.39. */
  function addCohort(count = 60) {
    return Array.from({ length: count }, (_, i) => {
      const ratio = Math.round((0.8 + i * 0.01) * 100) / 100;
      addUser({ ratio });
      return ratio;
    });
  }

  it('blends the app’s users from 50, leaving out every user who must not count', async () => {
    await withProfile();
    logBench();
    const ratios = addCohort();
    addUser({ birthDate: '2009-06-01', ratio: 1.3 }); // 17 years old
    addUser({ flags: ['ed_soft_stop'] });
    addUser({ flags: ['low_bmi'] });
    addUser({ flags: ['low_target_bmi'] });
    addUser({ flags: ['pregnancy'] });
    addUser({ compare: false });
    addUser({ consentVersion: '2026-12-v14' }); // an older consent
    addUser({ consentVersion: null });
    addUser({ sessions: 1 });
    addUser({ ratio: 2.4 }); // above 1.5 × the highest point over the bands (1.5) = 2.25
    addUser({ synthetic: true });
    addUser({ sex: 'female' });
    addUser({ sex: 'other', group: null });
    // The user's own ratio counts too: 1.25.
    const all = [...ratios, 1.25];
    const result = await standing();
    const bench = result.lifts[0]!;
    expect(bench.cohort.n).toBe(61);
    expect(bench.cohort.appWeight).toBeCloseTo(61 / 561, 10);
    const cohort = { n: 61, quantiles: cohortQuantiles(all) };
    expect(bench.percentile).toEqual(blendedPercentile(1.25, BENCH_MEN, cohort).percentile);
    expect(t.store.strength.saves).toHaveLength(1);
    expect(t.store.strength.saves[0]).toMatchObject({
      publish: true,
      cohort: {
        exerciseId: EXERCISE.bench,
        sex: 'male',
        n: 61,
        quantiles: cohort.quantiles,
        includesSynthetic: false,
        computedAt: NOW.toISOString(),
      },
    });
    // AC14: only every 5th percentile below 1,000 users; nobody else's value in the response.
    expect(Object.keys(t.store.strength.cohorts[0]!.quantiles!)).toHaveLength(19);
    const body = JSON.stringify(result);
    for (const id of t.store.users.keys()) if (id !== USER_ID) expect(body).not.toContain(id);
  });

  it('counts a user of sex `other` in the group they chose, and synthetic users only when included', async () => {
    t = await createTestApp({ strengthCohortSynthetic: true });
    t.store.exerciseCatalog = exerciseCatalogFixture();
    t.store.strength.references = [reference('male', '30-39', BENCH_MEN)];
    await withProfile();
    logBench();
    addCohort(48);
    addUser({ sex: 'other', group: 'male' });
    addUser({ synthetic: true });
    const bench = (await standing()).lifts[0]!;
    expect(bench.cohort.n).toBe(51);
    expect(t.store.strength.saves[0]!.cohort.includesSynthetic).toBe(true);
  });

  it('reports below 50 users as 0, with the reference alone', async () => {
    await withProfile();
    logBench();
    addCohort(48);
    const bench = (await standing()).lifts[0]!;
    expect(bench.cohort).toEqual({ n: 0, appWeight: 0 });
    expect(bench.percentile).toEqual({ value: 77, bound: 'exact' });
    expect(t.store.strength.cohorts[0]).toMatchObject({ n: 49, quantiles: null });
  });

  it('recomputes a cohort after 24 hours, publishing it only when n moved by 10 (D9)', async () => {
    await withProfile();
    logBench();
    addCohort();
    await standing();
    expect(t.store.strength.saves).toHaveLength(1);
    const first = structuredClone(t.store.strength.cohorts[0]!);

    // Fresh: not recomputed.
    t.clock.now = new Date(NOW.getTime() + 23 * 3_600_000);
    await standing();
    expect(t.store.strength.saves).toHaveLength(1);

    // 25 hours later with 5 more users: only the date moves.
    addCohort(5);
    const later = new Date(NOW.getTime() + 25 * 3_600_000);
    t.clock.now = later;
    let bench = (await standing(addDays(TODAY, 1))).lifts[0]!;
    expect(t.store.strength.saves[1]!.publish).toBe(false);
    expect(t.store.strength.cohorts[0]).toEqual({ ...first, computedAt: later.toISOString() });
    expect(bench.cohort.n).toBe(61);

    // 25 hours after that with 5 more: 71 against 61, published.
    addCohort(5);
    t.clock.now = new Date(later.getTime() + 25 * 3_600_000);
    bench = (await standing(addDays(TODAY, 2))).lifts[0]!;
    expect(t.store.strength.saves[2]!.publish).toBe(true);
    expect(bench.cohort.n).toBe(71);
  });

  it('recomputes a cohort stored with the other synthetic setting', async () => {
    await withProfile();
    logBench();
    t.store.strength.cohorts = [
      {
        exerciseId: EXERCISE.bench,
        sex: 'male',
        n: 0,
        quantiles: null,
        includesSynthetic: true,
        computedAt: NOW.toISOString(),
      },
    ];
    await standing();
    expect(t.store.strength.saves).toHaveLength(1);
    expect(t.store.strength.cohorts[0]!.includesSynthetic).toBe(false);
  });
});
