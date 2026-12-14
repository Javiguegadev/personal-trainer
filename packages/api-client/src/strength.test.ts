import {
  CONSENT_VERSION,
  QuantilesSchema,
  type Exercise,
  type GymWorkoutRequest,
  type StrengthComparison,
  type StrengthStandingResponse,
  type WorkoutSaveResponse,
  type WorkoutSetInput,
} from '@pt/contracts';
import {
  MutationObserver,
  QueryClient,
  dehydrate,
  hydrate,
  onlineManager,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { afterProfileSaved } from './hooks';
import { MOCK_EXERCISES } from './mock/exercises';
import { MOCK_COHORT_SIZES, MOCK_STRENGTH_REFERENCES, mockStrengthCohorts } from './mock/strength';
import { createMockApiClient } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import {
  applySetToStanding,
  registerStrengthMutations,
  strengthDeviceContext,
  strengthKeys,
  strengthStandingQueryOptions,
  withComparison,
  type SetStrengthComparisonVariables,
} from './strength';
import { profileInput } from './test/fixtures';
import {
  registerTrainingMutations,
  saveWorkoutVariables,
  trainingKeys,
  type SaveWorkoutVariables,
} from './training';

const NOW = new Date('2026-12-15T10:00:00.000Z');
const TODAY = '2026-12-15';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const workoutId = (n: number) => `a2400000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
const OWN = 'a2410000-0000-4000-8000-000000000001';

const exercise = (key: string): Exercise => {
  const found = MOCK_EXERCISES.find((e) => e.key === key);
  if (!found) throw new Error(`no mock exercise ${key}`);
  return found;
};
const bench = exercise('press-banca');
const militaryPress = exercise('press-militar');
const pulldown = exercise('jalon-pecho');

const set = (weightKg: number, reps: number): WorkoutSetInput => ({
  reps,
  weightKg,
  durationS: null,
  distanceM: null,
  restS: 90,
});

const gym = (
  exercises: GymWorkoutRequest['exercises'],
  localDate: string,
  n: number,
  catalog: readonly Exercise[] = MOCK_EXERCISES,
): SaveWorkoutVariables =>
  saveWorkoutVariables(
    workoutId(n),
    {
      kind: 'gym',
      name: null,
      minutes: 55,
      exercises,
      inputMethod: 'live',
      programSessionId: null,
      localDate,
      startedAt: `${localDate}T08:00:00.000Z`,
      sessionRpe: 7,
      recordedAt: at(n),
      today: TODAY,
      locale: 'es',
    },
    catalog,
  );

/** A 36-year-old woman of 60 kg (the fixture) on the mock, with consent and a profile. */
async function setup(email = 'ana@example.com', profile: Partial<typeof profileInput> = {}) {
  const token = mockAccessToken(mockUserFromEmail(email));
  const api = createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({ ...profileInput, ...profile, today: TODAY });
  return { api, ...client(api) };
}

function client(api: ReturnType<typeof createMockApiClient>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerStrengthMutations(queryClient, api);
  registerTrainingMutations(queryClient, api);
  return {
    queryClient,
    setComparison: (variables: SetStrengthComparisonVariables) =>
      new MutationObserver<StrengthComparison, unknown, SetStrengthComparisonVariables>(
        queryClient,
        { mutationKey: strengthKeys.comparison },
      ).mutate(variables),
    saveWorkout: (variables: SaveWorkoutVariables) =>
      new MutationObserver<WorkoutSaveResponse, unknown, SaveWorkoutVariables>(queryClient, {
        mutationKey: trainingKeys.saveWorkout,
      }).mutate(variables),
    cached: () =>
      queryClient.getQueryData<StrengthStandingResponse>(strengthKeys.standing('es')) ?? null,
    load: () => queryClient.fetchQuery(strengthStandingQueryOptions(api, 'es', TODAY)),
  };
}

/** Two bench press sessions (40 kg × 5, then 42.5 kg × 5), one of the press and one pulldown. */
async function logLifts(api: Awaited<ReturnType<typeof setup>>['api']) {
  await api.saveWorkout(workoutId(1), {
    ...gym([{ exerciseId: bench.id, sets: [set(40, 5)] }], '2026-12-01', 1).request,
  });
  await api.saveWorkout(workoutId(2), {
    ...gym(
      [
        { exerciseId: bench.id, sets: [set(42.5, 5)] },
        { exerciseId: militaryPress.id, sets: [set(25, 6)] },
        { exerciseId: pulldown.id, sets: [set(35, 10)] },
      ],
      '2026-12-08',
      2,
    ).request,
  });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => onlineManager.setOnline(true));

describe('the mock strength data (spec 024)', () => {
  it('has the references of the mock catalog: the four anchors and their derived lifts', () => {
    for (const key of ['press-banca', 'sentadilla', 'peso-muerto', 'prensa', 'press-militar']) {
      // Two sexes, five age bands.
      expect(
        MOCK_STRENGTH_REFERENCES.filter((r) => r.exerciseId === exercise(key).id),
      ).toHaveLength(10);
    }
    const press = MOCK_STRENGTH_REFERENCES.find(
      (r) => r.exerciseId === militaryPress.id && r.sex === 'male',
    )!;
    expect(press.anchorExerciseId).toBe(bench.id);
    expect(press.approximate).toBe(true);
    expect(MOCK_STRENGTH_REFERENCES.some((r) => r.exerciseId === pulldown.id)).toBe(false);
  });

  it('has a cohort for each lift with a reference only, every 5th percentile (D9)', () => {
    const cohorts = mockStrengthCohorts('male', [bench.id, militaryPress.id, pulldown.id], at(0));
    expect(cohorts.map((c) => [c.exerciseId, c.n])).toEqual([
      [bench.id, MOCK_COHORT_SIZES.anchor.male],
      [militaryPress.id, MOCK_COHORT_SIZES.derived.male],
    ]);
    for (const cohort of cohorts) {
      expect(QuantilesSchema.safeParse(cohort.quantiles).success).toBe(true);
      expect(Object.keys(cohort.quantiles!)).toHaveLength(19);
    }
  });
});

describe('mock backend strength standing (spec 024 AC7, AC9, AC10, AC13, D5)', () => {
  it('ranks each lift against the blend of the reference and the mock cohort', async () => {
    const { api } = await setup();
    await logLifts(api);
    const standing = await api.getStrengthStanding({ locale: 'es', today: TODAY });
    expect(standing.status).toBe('on');
    expect(standing.group).toBe('female');
    const lift = (id: string) => standing.lifts.find((l) => l.exerciseId === id)!;

    // 42.5 kg × 5: an estimated 1RM of 49.5 kg, 0.83 × 60 kg.
    expect(lift(bench.id)).toMatchObject({
      bestE1rmKg: 49.5,
      bestDate: '2026-12-08',
      bodyWeightKg: 60,
      ratio: 0.83,
      approximate: false,
      anchor: null,
      cohort: { n: MOCK_COHORT_SIZES.anchor.female },
      reason: null,
    });
    expect(lift(bench.id).percentile).not.toBeNull();
    expect(lift(bench.id).league).not.toBeNull();
    expect(lift(bench.id).cohort.appWeight).toBeCloseTo(180 / 680, 2);

    // A derived lift: "Aproximado", "calculado a partir del press de banca".
    expect(lift(militaryPress.id)).toMatchObject({
      approximate: true,
      anchor: { exerciseId: bench.id, name: 'Press de banca' },
    });
    // No reference and no cohort (AC9).
    expect(lift(pulldown.id)).toMatchObject({
      percentile: null,
      league: null,
      reason: 'not_enough_data',
    });
    expect(standing.overall?.exerciseIds).toEqual(
      expect.arrayContaining([bench.id, militaryPress.id]),
    );
  });

  it("never compares the user's own exercises", async () => {
    const { api } = await setup();
    const { exercise: own } = await api.saveCustomExercise(OWN, {
      name: 'Press en máquina del gimnasio',
      tracking: 'weight_reps',
      primaryMuscle: 'chest',
      recordedAt: at(0),
    });
    for (const [n, date] of [
      [1, '2026-12-01'],
      [2, '2026-12-08'],
    ] as const) {
      await api.saveWorkout(
        workoutId(n),
        gym([{ exerciseId: OWN, sets: [set(50, 8)] }], date, n, [...MOCK_EXERCISES, own!]).request,
      );
    }
    const standing = await api.getStrengthStanding({ locale: 'es', today: TODAY });
    expect(standing.lifts).toEqual([
      expect.objectContaining({ exerciseId: OWN, percentile: null, reason: 'no_reference' }),
    ]);
  });

  it('compares nothing with the setting off, and refuses a group from a woman (D5)', async () => {
    const { api } = await setup();
    await logLifts(api);
    expect(await api.setStrengthComparison({ enabled: false })).toEqual({
      enabled: false,
      group: null,
    });
    expect(await api.getStrengthStanding({ locale: 'es', today: TODAY })).toMatchObject({
      status: 'off',
      lifts: [],
      overall: null,
    });
    await expect(api.setStrengthComparison({ enabled: true, group: 'male' })).rejects.toMatchObject(
      { status: 400, code: 'validation_error', fields: { group: 'not_allowed' } },
    );
    expect((await api.exportData()).strengthComparison).toEqual({ enabled: false, group: null });
  });

  it('asks sex `other` to choose a group, then compares with it', async () => {
    const { api } = await setup('alex@example.com', { sex: 'other' });
    await logLifts(api);
    expect((await api.getStrengthStanding({ locale: 'es', today: TODAY })).status).toBe(
      'choose_group',
    );
    await api.setStrengthComparison({ enabled: true, group: 'male' });
    const standing = await api.getStrengthStanding({ locale: 'en', today: TODAY });
    expect(standing).toMatchObject({ status: 'on', group: 'male' });
    expect(standing.lifts.find((l) => l.exerciseId === bench.id)?.name).toBe('Bench press');
    // Left out, the group stays.
    expect(await api.setStrengthComparison({ enabled: false })).toEqual({
      enabled: false,
      group: 'male',
    });
  });

  it('refuses a day far from the clock and a user without a profile', async () => {
    const { api } = await setup();
    await expect(
      api.getStrengthStanding({ locale: 'es', today: '2026-12-20' }),
    ).rejects.toBeInstanceOf(ApiError);
    const token = mockAccessToken(mockUserFromEmail('nadie@example.com'));
    const other = createMockApiClient({ getAccessToken: async () => token, now: () => NOW });
    await other.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
    await expect(other.getStrengthStanding({ locale: 'es', today: TODAY })).rejects.toMatchObject({
      fields: { profile: 'required' },
    });
  });
});

describe('the cached standing on the device (AC13, AC15)', () => {
  it('switches comparisons off at once and keeps a safety status (withComparison)', async () => {
    const { api } = await setup();
    await logLifts(api);
    const standing = await api.getStrengthStanding({ locale: 'es', today: TODAY });
    expect(withComparison(standing, { enabled: false })).toMatchObject({
      status: 'off',
      comparison: { enabled: false, group: null },
      group: null,
      overall: null,
      lifts: [],
    });
    const teen = { ...standing, status: 'teen' as const, lifts: [] };
    expect(withComparison(teen, { enabled: false }).status).toBe('teen');
    // Switched on, the lifts come with the refetch; a left-out group stays.
    const off = withComparison(standing, { enabled: false });
    expect(withComparison(off, { enabled: true })).toMatchObject({
      status: 'off',
      comparison: { enabled: true, group: null },
    });
  });

  it('takes the body weight of today as the server picks it, else the profile weight', () => {
    const me = { profile: { ...profileInput, safetyFlags: [], goal: 'maintain' as const } };
    expect(strengthDeviceContext(undefined, [], TODAY)).toBeNull();
    expect(strengthDeviceContext({ profile: null }, [], TODAY)).toBeNull();
    expect(strengthDeviceContext(me as never, [], TODAY)).toEqual({
      today: TODAY,
      profile: { sex: 'female', birthDate: '1990-05-01', safetyFlags: [], heightCm: 165 },
      bodyWeightKg: 60,
    });
    const weights = [
      { localDate: '2026-10-01', weightKg: 64 },
      { localDate: '2026-12-10', weightKg: 61.5 },
    ];
    expect(strengthDeviceContext(me as never, weights, TODAY)?.bodyWeightKg).toBe(61.5);
    expect(
      strengthDeviceContext(me as never, [{ localDate: '2026-10-01', weightKg: 64 }], TODAY)
        ?.bodyWeightKg,
    ).toBe(60);
  });

  it('places a heavier set in the cached standing, offline too', async () => {
    const { api, queryClient, cached, load } = await setup();
    await logLifts(api);
    const before = await load();
    onlineManager.setOnline(false);
    const context = {
      today: TODAY,
      profile: { sex: 'female' as const, birthDate: '1990-05-01', safetyFlags: [], heightCm: 165 },
      bodyWeightKg: 60,
    };
    applySetToStanding(
      queryClient,
      { exerciseId: bench.id, set: { reps: 5, weightKg: 50, durationS: null, distanceM: null } },
      context,
    );
    const lift = cached()!.lifts.find((l) => l.exerciseId === bench.id)!;
    const old = before.lifts.find((l) => l.exerciseId === bench.id)!;
    expect(lift).toMatchObject({ bestE1rmKg: 58.5, ratio: 0.98, bestDate: TODAY });
    expect(lift.percentile!.value).toBeGreaterThan(old.percentile!.value);
    expect(cached()!.computedAt).toBe(before.computedAt);

    // A lighter set changes nothing.
    const now = cached();
    applySetToStanding(
      queryClient,
      { exerciseId: bench.id, set: { reps: 5, weightKg: 30, durationS: null, distanceM: null } },
      context,
    );
    expect(cached()).toBe(now);
  });

  it('switches the setting off at once, queued offline across a restart', async () => {
    const { api, queryClient, setComparison, cached, load } = await setup();
    await logLifts(api);
    await load();
    onlineManager.setOnline(false);
    void setComparison({ enabled: false });
    await tick();
    expect(cached()).toMatchObject({ status: 'off', lifts: [] });
    expect((await api.getStrengthStanding({ locale: 'es', today: TODAY })).status).toBe('on');

    const saved = JSON.parse(JSON.stringify(dehydrate(queryClient))) as ReturnType<
      typeof dehydrate
    >;
    const restarted = client(api);
    hydrate(restarted.queryClient, saved);
    expect(restarted.cached()?.status).toBe('off');
    onlineManager.setOnline(true);
    await restarted.queryClient.resumePausedMutations();
    expect((await api.getStrengthStanding({ locale: 'es', today: TODAY })).status).toBe('off');
    expect(restarted.queryClient.isMutating()).toBe(0);
  });

  it('undoes a setting the API refuses, and says why', async () => {
    const { api, queryClient, setComparison, cached, load } = await setup();
    await logLifts(api);
    await load();
    await expect(setComparison({ enabled: false, group: 'male' })).rejects.toBeInstanceOf(ApiError);
    expect(cached()).toMatchObject({ status: 'on', comparison: { enabled: true, group: null } });
    expect(queryClient.getQueryData(strengthKeys.rejected)).toEqual({
      code: 'validation_error',
      fields: { group: 'not_allowed' },
    });
  });

  it('refetches the standing after a saved workout, and drops it after a profile change', async () => {
    const { api, queryClient, saveWorkout, cached, load } = await setup();
    await logLifts(api);
    const first = await load();
    await saveWorkout(gym([{ exerciseId: bench.id, sets: [set(50, 5)] }], TODAY, 3));
    await tick();
    expect(queryClient.getQueryState(strengthKeys.standing('es'))?.isInvalidated).toBe(true);
    const after = (await load()).lifts.find((l) => l.exerciseId === bench.id)!;
    expect(after.bestE1rmKg).toBe(58.5);
    expect(after.bestE1rmKg).toBeGreaterThan(
      first.lifts.find((l) => l.exerciseId === bench.id)!.bestE1rmKg,
    );

    onlineManager.setOnline(false);
    afterProfileSaved(queryClient, await api.me());
    expect(cached()).toBeNull();
  });
});
