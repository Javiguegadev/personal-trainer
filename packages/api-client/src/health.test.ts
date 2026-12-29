import {
  CONSENT_VERSION,
  type ActivityWorkoutRequest,
  type HealthImportRequest,
  type HealthImportResponse,
  type HealthWorkout,
} from '@pt/contracts';
import {
  MutationObserver,
  QueryClient,
  dehydrate,
  hydrate,
  onlineManager,
} from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkinKeys, checkinsQueryOptions, optimisticCheckin } from './checkins';
import {
  deleteImportedMutationOptions,
  healthImportChanges,
  healthKeys,
  registerHealthMutations,
  type HealthImportEvents,
  type HealthImportVariables,
} from './health';
import { queryKeys } from './hooks';
import { createMockApiClient } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { profileInput } from './test/fixtures';
import { trainingKeys, workoutsQueryOptions } from './training';
import { weightKeys, weightsQueryOptions } from './weights';

/** The profile is made on Tuesday 1 December (60 kg, a typed entry that day); the syncs run on the 16th. */
const SETUP = new Date('2026-12-01T10:00:00.000Z');
const NOW = new Date('2026-12-16T10:00:00.000Z');
const TODAY = '2026-12-16';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();

const run = (externalId: string, localDate: string, hour = 18): HealthWorkout => ({
  externalId,
  localDate,
  startedAt: `${localDate}T${String(hour).padStart(2, '0')}:00:00.000Z`,
  minutes: 45,
  kind: 'cardio',
  activity: 'running',
  name: null,
  originName: 'Garmin Connect',
});

/** A sync of a night, a weight and a run. */
const sync = (patch: Partial<HealthImportRequest> = {}): HealthImportRequest => ({
  platform: 'apple_health',
  sleep: [{ localDate: TODAY, minutes: 402, endedAt: '2026-12-16T06:30:00.000Z' }],
  weights: [{ localDate: TODAY, weightKg: 60.4, measuredAt: '2026-12-16T07:05:00.000Z' }],
  workouts: [run('hk-1', '2026-12-15')],
  deletedWorkoutIds: [],
  recordedAt: at(0),
  today: TODAY,
  ...patch,
});

async function setup(options: { birthDate?: string; edSoftStop?: boolean } = {}) {
  let clock = SETUP;
  const token = mockAccessToken(mockUserFromEmail('ana@example.com'));
  const api = createMockApiClient({ getAccessToken: async () => token, now: () => clock });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({
    ...profileInput,
    birthDate: options.birthDate ?? profileInput.birthDate,
    today: '2026-12-01',
  });
  clock = NOW;
  if (options.edSoftStop) {
    // `ed_soft_stop` is raised through the assistant: the profile form never sets it (spec 017 AC1).
    await api.askAssistant({
      question: 'Vomito después de comer para no engordar',
      history: [],
      topic: null,
      today: TODAY,
      locale: 'es',
    });
  }
  return { api, ...client(api) };
}

type Api = ReturnType<typeof createMockApiClient>;

function client(api: Api, events: HealthImportEvents = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerHealthMutations(queryClient, api, events);
  const send = (variables: HealthImportVariables) =>
    new MutationObserver<HealthImportResponse, unknown, HealthImportVariables>(queryClient, {
      mutationKey: healthKeys.import,
    }).mutate(variables);
  const load = () =>
    Promise.all([
      queryClient.fetchQuery(checkinsQueryOptions(api, TODAY)),
      queryClient.fetchQuery(weightsQueryOptions(api, TODAY)),
      queryClient.fetchQuery(workoutsQueryOptions(api, TODAY)),
    ]);
  const invalidated = (queryKey: readonly unknown[]) =>
    queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
  return { queryClient, send, load, invalidated };
}

const checkinOf = async (api: Api, localDate: string) =>
  (await api.listCheckins({ from: localDate, to: localDate })).checkins[0] ?? null;
const weights = async (api: Api) =>
  (await api.listWeights({ from: '2026-11-01', to: TODAY })).entries;
const workouts = async (api: Api) =>
  (await api.listWorkouts({ from: '2026-11-01', to: TODAY })).workouts;

/** A workout the user logs by hand ("Añadir actividad"). */
const ownActivity = (localDate: string, recordedAt = at(60)): ActivityWorkoutRequest => ({
  kind: 'cardio',
  activity: 'running',
  name: null,
  minutes: 40,
  inputMethod: 'activity',
  localDate,
  startedAt: `${localDate}T08:00:00.000Z`,
  sessionRpe: null,
  recordedAt,
  today: TODAY,
  locale: 'es',
});

afterEach(() => onlineManager.setOnline(true));

describe('healthImportChanges', () => {
  it('says which lists an import changed', () => {
    const none: HealthImportResponse = {
      sleep: { written: [], skipped: [TODAY] },
      weights: { written: [], skipped: [], held: [] },
      workouts: { written: [], skipped: ['hk-1'], deleted: [] },
      metrics: { days: [], workouts: [] },
      weightsIgnored: false,
      targetsChange: null,
    };
    const nothing = { sleep: false, weights: false, workouts: false, metrics: false };
    expect(healthImportChanges(none)).toEqual(nothing);
    expect(
      healthImportChanges({ ...none, workouts: { written: [], skipped: [], deleted: ['hk-1'] } }),
    ).toEqual({ ...nothing, workouts: true });
    // A night beside a typed sleep changes only the metrics (spec 040).
    expect(healthImportChanges({ ...none, metrics: { days: [TODAY], workouts: [] } })).toEqual({
      ...nothing,
      metrics: true,
    });
  });
});

describe('optimisticCheckin', () => {
  it('keeps the source the form saves with (spec 027 AC9)', () => {
    const answers = {
      localDate: TODAY,
      sleepMinutes: 402,
      stress: 'normal' as const,
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: at(0),
      today: TODAY,
    };
    expect(optimisticCheckin(answers).source).toBe('manual');
    expect(optimisticCheckin({ ...answers, sleepSource: 'health_import' }).source).toBe(
      'health_import',
    );
  });
});

describe('health import mutation (spec 027 AC4, AC17)', () => {
  it('writes the night, the weight and the run, tells the app and refetches what changed', async () => {
    const { api } = await setup();
    const imported = vi.fn();
    const { send, load, invalidated } = client(api, { imported });
    await load();

    const response = await send(sync());
    expect(response).toMatchObject({
      sleep: { written: [TODAY], skipped: [] },
      weights: { written: [TODAY], skipped: [], held: [] },
      workouts: { written: ['hk-1'], skipped: [], deleted: [] },
      metrics: { days: [], workouts: [] },
      weightsIgnored: false,
    });
    expect(imported).toHaveBeenCalledWith(response, sync());
    expect(invalidated(checkinKeys.list)).toBe(true);
    expect(invalidated(weightKeys.list)).toBe(true);
    expect(invalidated(trainingKeys.log)).toBe(true);

    expect(await checkinOf(api, TODAY)).toMatchObject({
      sleepMinutes: 402,
      stress: null,
      source: 'health_import',
    });
    expect((await weights(api)).at(-1)).toMatchObject({
      localDate: TODAY,
      weightKg: 60.4,
      source: 'health_import',
    });
    expect(await workouts(api)).toEqual([
      expect.objectContaining({
        localDate: '2026-12-15',
        kind: 'cardio',
        activity: 'running',
        minutes: 45,
        inputMethod: 'health_import',
        importPlatform: 'apple_health',
        originName: 'Garmin Connect',
        exercises: [],
      }),
    ]);
    // The store's id is never listed (only exported, AC18).
    expect((await workouts(api))[0]).not.toHaveProperty('externalId');
  });

  it('leaves the same rows when the same sync arrives twice, and refetches nothing (AC17)', async () => {
    const { api, send, load, invalidated } = await setup();
    await send(sync());
    const before = { weights: await weights(api), workouts: await workouts(api) };
    await load();

    const again = await send(sync({ recordedAt: at(60) }));
    expect(again.sleep.written).toEqual([]);
    expect(again.weights.written).toEqual([]);
    expect(again.workouts).toEqual({ written: [], skipped: ['hk-1'], deleted: [] });
    expect({ weights: await weights(api), workouts: await workouts(api) }).toEqual(before);
    expect(invalidated(checkinKeys.list)).toBe(false);
    expect(invalidated(trainingKeys.log)).toBe(false);
  });

  it('queues a sync made offline and sends it once after a restart (AC4)', async () => {
    const { api, queryClient, send } = await setup();
    onlineManager.setOnline(false);
    void send(sync());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queryClient.isMutating({ mutationKey: healthKeys.import })).toBe(1);
    expect(await workouts(api)).toEqual([]);

    // The app is closed: only the dehydrated state survives.
    const saved = JSON.parse(JSON.stringify(dehydrate(queryClient))) as ReturnType<
      typeof dehydrate
    >;
    expect(saved.mutations).toHaveLength(1);

    const imported = vi.fn();
    const restarted = client(api, { imported });
    hydrate(restarted.queryClient, saved);
    onlineManager.setOnline(true);
    await restarted.queryClient.resumePausedMutations();
    expect((await workouts(api)).map((w) => w.inputMethod)).toEqual(['health_import']);
    // The held weights of a queued sync reach the device even before a screen mounts (D4).
    expect(imported).toHaveBeenCalledTimes(1);
    expect(restarted.queryClient.isMutating()).toBe(0);
  });

  it('announces the targets change of an imported weight that becomes the latest (AC12)', async () => {
    const { api, queryClient, send } = await setup();
    queryClient.setQueryData(queryKeys.me, await api.me());
    const response = await send(
      sync({
        weights: [{ localDate: TODAY, weightKg: 58.5, measuredAt: '2026-12-16T07:05:00.000Z' }],
      }),
    );
    expect(response.targetsChange).not.toBeNull();
    expect(queryClient.getQueryData(weightKeys.targetsChange)).toEqual(response.targetsChange);
    expect((await api.me()).profile?.weightKg).toBe(58.5);
    expect(queryClient.getQueryState(queryKeys.me)?.isInvalidated).toBe(true);
  });

  it('does not send a refused sync again, and tells the app (AC17)', async () => {
    const { api } = await setup();
    const rejected = vi.fn();
    const { queryClient, send } = client(api, { rejected });
    const old = sync({
      sleep: [{ localDate: '2026-11-01', minutes: 402, endedAt: '2026-11-01T06:30:00.000Z' }],
    });
    await expect(send(old)).rejects.toMatchObject({ status: 400 });
    const rejection = {
      recordedAt: old.recordedAt,
      code: 'validation_error',
      fields: { 'sleep.0.localDate': 'too_old' },
    };
    expect(queryClient.getQueryData(healthKeys.rejected)).toEqual(rejection);
    expect(rejected).toHaveBeenCalledWith(rejection, old);
    expect(await workouts(api)).toEqual([]);
  });
});

describe('mock backend: the import rules (spec 027)', () => {
  it('never replaces a typed sleep or weight, nor writes a deleted check-in (AC8, AC11)', async () => {
    const { api } = await setup();
    await api.saveCheckin(TODAY, {
      sleepMinutes: 450,
      stress: 'normal',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      recordedAt: at(-3600),
      today: TODAY,
    });
    await api.deleteCheckin('2026-12-15', { recordedAt: at(-3600), today: TODAY });
    await api.saveWeight(TODAY, { weightKg: 60.1, recordedAt: at(-3600), today: TODAY });

    const response = await api.importHealth(
      sync({
        sleep: [
          { localDate: '2026-12-15', minutes: 390, endedAt: '2026-12-15T06:30:00.000Z' },
          { localDate: TODAY, minutes: 402, endedAt: '2026-12-16T06:30:00.000Z' },
        ],
      }),
    );
    expect(response.sleep).toEqual({ written: [], skipped: ['2026-12-15', TODAY] });
    expect(response.weights.skipped).toEqual([TODAY]);
    expect(await checkinOf(api, TODAY)).toMatchObject({ sleepMinutes: 450, source: 'manual' });
    expect(await checkinOf(api, '2026-12-15')).toBeNull();
    expect((await weights(api)).at(-1)).toMatchObject({ weightKg: 60.1, source: 'manual' });
  });

  it('holds a weight more than 3 % away; "Añadir" saves it as the user’s (AC11, D18)', async () => {
    const { api } = await setup();
    const response = await api.importHealth(
      sync({
        weights: [{ localDate: TODAY, weightKg: 62, measuredAt: '2026-12-16T07:05:00.000Z' }],
      }),
    );
    expect(response.weights).toEqual({
      written: [],
      skipped: [],
      held: [
        { localDate: TODAY, weightKg: 62, measuredAt: '2026-12-16T07:05:00.000Z', previousKg: 60 },
      ],
    });
    expect((await weights(api)).map((w) => w.localDate)).toEqual(['2026-12-01']);

    await api.saveWeight(TODAY, { weightKg: 62, recordedAt: at(60), today: TODAY });
    expect((await weights(api)).at(-1)).toMatchObject({ weightKg: 62, source: 'manual' });
    expect((await api.me()).profile?.weightKg).toBe(62);
  });

  it('holds every imported weight of a minor (D17)', async () => {
    const { api } = await setup({ birthDate: '2010-03-01' });
    const response = await api.importHealth(sync());
    expect(response.weights.held.map((w) => w.localDate)).toEqual([TODAY]);
    expect(response.weights.written).toEqual([]);
  });

  it('ignores imported weights under ed_soft_stop, also through the weight route (AC10)', async () => {
    const { api } = await setup({ edSoftStop: true });
    const response = await api.importHealth(sync());
    expect(response.weightsIgnored).toBe(true);
    expect(response.weights).toEqual({ written: [], skipped: [TODAY], held: [] });
    expect(response.sleep.written).toEqual([TODAY]);

    const saved = await api.saveWeight(TODAY, {
      weightKg: 60.4,
      source: 'health_import',
      recordedAt: at(60),
      today: TODAY,
    });
    expect(saved).toEqual({ entry: null, targetsChange: null });
    expect((await weights(api)).map((w) => w.localDate)).toEqual(['2026-12-01']);
  });

  it('never imports a store id twice, even after the user deleted it (AC14)', async () => {
    const { api } = await setup();
    await api.importHealth(sync());
    const [copy] = await workouts(api);
    await api.deleteWorkout(copy!.id, { recordedAt: at(60) });

    const again = await api.importHealth(sync({ recordedAt: at(120) }));
    expect(again.workouts).toEqual({ written: [], skipped: ['hk-1'], deleted: [] });
    expect(await workouts(api)).toEqual([]);
  });

  it('skips a workout the user logged at the same time, and a second app’s copy (AC14)', async () => {
    const { api } = await setup();
    const own = ownActivity('2026-12-14');
    await api.saveWorkout('5d0f3c1a-8b2e-4f6a-9c7d-1e2b3a4c5d6e', own);
    const response = await api.importHealth(
      sync({
        workouts: [
          { ...run('hk-own', '2026-12-14'), startedAt: '2026-12-14T08:10:00.000Z' },
          run('hk-garmin', '2026-12-15'),
          { ...run('hk-strava', '2026-12-15'), originName: 'Strava' },
        ],
      }),
    );
    expect(response.workouts.written).toEqual(['hk-garmin']);
    expect(response.workouts.skipped).toEqual(['hk-own', 'hk-strava']);
  });

  it('an edit makes the copy the user’s and keeps its origin; a store deletion spares it (AC15, AC16)', async () => {
    const { api } = await setup();
    await api.importHealth(
      sync({ workouts: [run('hk-1', '2026-12-14'), run('hk-2', '2026-12-15')] }),
    );
    const listed = await workouts(api);
    const edited = listed.find((w) => w.localDate === '2026-12-14')!;
    const saved = await api.saveWorkout(edited.id, {
      ...ownActivity('2026-12-14'),
      startedAt: edited.startedAt,
      minutes: 50,
    });
    expect(saved.workout).toMatchObject({
      inputMethod: 'activity',
      minutes: 50,
      importPlatform: 'apple_health',
      originName: 'Garmin Connect',
    });

    const response = await api.importHealth(
      sync({
        sleep: [],
        weights: [],
        workouts: [],
        deletedWorkoutIds: ['hk-1', 'hk-2'],
        recordedAt: at(120),
      }),
    );
    expect(response.workouts.deleted).toEqual(['hk-2']);
    expect((await workouts(api)).map((w) => w.id)).toEqual([edited.id]);
    // The edited copy keeps its store id: never imported again.
    const again = await api.importHealth(
      sync({ workouts: [run('hk-1', '2026-12-14')], recordedAt: at(180) }),
    );
    expect(again.workouts.skipped).toEqual(['hk-1']);
  });

  it('imported rows keep no streak and leave the user ten workouts a day (D18, D21)', async () => {
    const { api } = await setup();
    const before = (await api.getReview({ today: TODAY })).streak;
    await api.importHealth(
      sync({
        workouts: Array.from({ length: 6 }, (_, i) => run(`hk-${i}`, '2026-12-15', 8 + i * 2)),
      }),
    );
    expect((await workouts(api)).length).toBe(6);
    expect((await api.getReview({ today: TODAY })).streak).toEqual(before);

    for (let i = 0; i < 10; i += 1) {
      await api.saveWorkout(
        `5d0f3c1a-8b2e-4f6a-9c7d-1e2b3a4c5d${String(i).padStart(2, '0')}`,
        ownActivity('2026-12-15'),
      );
    }
    expect((await workouts(api)).length).toBe(16);
  });

  it('a check-in over an import-only one wins whatever its time; the sleep stays imported while untouched (D22, AC9)', async () => {
    const { api } = await setup();
    await api.importHealth(sync());
    const answers = {
      sleepMinutes: 402,
      stress: 'high' as const,
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      // A device clock behind the night's end.
      recordedAt: '2026-12-16T06:00:00.000Z',
      today: TODAY,
    };
    const kept = await api.saveCheckin(TODAY, { ...answers, sleepSource: 'health_import' });
    expect(kept.checkin).toMatchObject({
      sleepMinutes: 402,
      stress: 'high',
      source: 'health_import',
    });

    const tapped = await api.saveCheckin(TODAY, {
      ...answers,
      sleepMinutes: 420,
      sleepSource: 'health_import',
      recordedAt: at(60),
    });
    expect(tapped.checkin).toMatchObject({ sleepMinutes: 420, source: 'manual' });
  });

  it('"Borrar los datos importados" removes what the user did not change (AC6, D7)', async () => {
    const { api } = await setup();
    await api.importHealth(
      sync({
        sleep: [
          { localDate: '2026-12-15', minutes: 390, endedAt: '2026-12-15T06:30:00.000Z' },
          { localDate: TODAY, minutes: 402, endedAt: '2026-12-16T06:30:00.000Z' },
        ],
        workouts: [run('hk-1', '2026-12-14'), run('hk-2', '2026-12-15')],
      }),
    );
    // The user answers today's check-in and edits one workout.
    await api.saveCheckin(TODAY, {
      sleepMinutes: 402,
      stress: 'normal',
      workShift: null,
      shiftStartMinute: null,
      shiftEndMinute: null,
      sleepSource: 'health_import',
      recordedAt: at(60),
      today: TODAY,
    });
    const edited = (await workouts(api)).find((w) => w.localDate === '2026-12-14')!;
    await api.saveWorkout(edited.id, { ...ownActivity('2026-12-14'), minutes: 50 });

    const { queryClient } = client(api);
    const options = deleteImportedMutationOptions(api, queryClient);
    const removed = await new MutationObserver(queryClient, options).mutate({ today: TODAY });
    expect(removed).toMatchObject({ sleepDays: 2, weights: 1, workouts: 1 });
    expect(await checkinOf(api, '2026-12-15')).toBeNull();
    expect(await checkinOf(api, TODAY)).toMatchObject({
      sleepMinutes: null,
      stress: 'normal',
      source: 'manual',
    });
    expect((await weights(api)).map((w) => w.localDate)).toEqual(['2026-12-01']);
    expect((await api.me()).profile?.weightKg).toBe(60);
    expect((await workouts(api)).map((w) => w.id)).toEqual([edited.id]);

    // Connecting again reads the days again (D7).
    const again = await api.importHealth(
      sync({ workouts: [run('hk-2', '2026-12-15')], recordedAt: at(180) }),
    );
    expect(again.weights.written).toEqual([TODAY]);
    expect(again.workouts.written).toEqual(['hk-2']);
  });

  it('exports the store id of an imported workout (AC18)', async () => {
    const { api } = await setup();
    await api.importHealth(sync());
    const data = await api.exportData();
    expect(data.workouts).toEqual([
      expect.objectContaining({ externalId: 'hk-1', importPlatform: 'apple_health' }),
    ]);
  });
});
