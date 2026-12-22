import {
  CONSENT_VERSION,
  type AiJob,
  type TrainingAdaptationResponse,
  type WorkoutUpsertRequest,
} from '@pt/contracts';
import { addDays, adaptationToShow } from '@pt/core';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { aiJobKeys } from './ai-jobs';
import { ApiError, createApiClient, isApiError } from './client';
import { MOCK_PLAN_KEY } from './mock/ai-jobs';
import { createMockApiClient, type KeyValueStorage } from './mock/backend';
import { MOCK_EXERCISES } from './mock/exercises';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { MOCK_ADAPTATION_KEY } from './mock/training-adaptation';
import { profileInput } from './test/fixtures';
import { trainingKeys } from './training';
import {
  adaptationKeys,
  decideAdaptationMutationOptions,
  dismissAdaptation,
  explainAdaptationMutationOptions,
} from './training-adaptation';

/** The weekly training proposal on the device (spec 031). Today is Wednesday 11 November 2026. */
const NOW = new Date('2026-11-11T10:00:00.000Z');
const TODAY = '2026-11-11';
const WEEK = '2026-11-02';
const id = (n: number) => `31000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRESS = MOCK_EXERCISES.find((e) => e.key === 'press-banca') ?? MOCK_EXERCISES[0]!;
const PROGRAM = id(1);
const SESSION = id(2);

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const DAYS = [0, 1, 2, 3].flatMap((w) => [1, 4].map((d) => addDays('2026-10-12', 7 * w + d)));
const TOP = DAYS.map(() => 12);
const STALL = DAYS.map(() => 10);

const workout = (localDate: string, n: number, reps: number): WorkoutUpsertRequest => ({
  kind: 'gym',
  name: 'Torso',
  localDate,
  startedAt: `${localDate}T17:00:00.000Z`,
  minutes: 50,
  sessionRpe: null,
  inputMethod: 'program',
  programSessionId: SESSION,
  plannedWorkoutId: null,
  today: TODAY,
  exercises: [
    {
      exerciseId: PRESS.id,
      sets: [1, 2, 3].map(() => ({
        reps,
        weightKg: 60,
        durationS: null,
        distanceM: null,
        restS: null,
      })),
    },
  ],
  recordedAt: `${localDate}T18:00:0${n % 10}.000Z`,
  locale: 'es',
});

async function setup(options: { plan?: string; reps?: number[]; mock?: object } = {}) {
  const storage = memoryStorage();
  storage.setItem(MOCK_PLAN_KEY, JSON.stringify({ plan: options.plan ?? 'beta_lab' }));
  storage.setItem(MOCK_ADAPTATION_KEY, JSON.stringify(options.mock ?? { stepMs: 0 }));
  let now = NOW;
  const api = createMockApiClient({
    getAccessToken: async () => mockAccessToken(mockUserFromEmail('ana@example.com')),
    now: () => now,
    storage,
  });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({ ...profileInput, today: TODAY });
  await api.saveProgram(PROGRAM, {
    name: 'Mi rutina',
    origin: 'user',
    templateKey: null,
    aiJobId: null,
    sessions: [
      {
        id: SESSION,
        name: 'Torso',
        exercises: [
          {
            exerciseId: PRESS.id,
            sets: 3,
            repsMin: 8,
            repsMax: 12,
            durationS: null,
            restS: 120,
          },
        ],
      },
    ],
    recordedAt: '2026-10-01T10:00:00.000Z',
    locale: 'es',
  });
  for (const [i, reps] of (options.reps ?? TOP).entries()) {
    await api.saveWorkout(id(100 + i), workout(DAYS[i]!, i, reps));
  }
  return { api, later: (ms: number) => void (now = new Date(now.getTime() + ms)) };
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (e: unknown) => (isApiError(e) ? e.code : 'other'),
  );
const read = (t: Awaited<ReturnType<typeof setup>>) =>
  t.api.getTrainingAdaptation({ today: TODAY });
const accept = { decision: 'accept', today: TODAY, locale: 'es' } as const;
const nextOf = (program: { sessions: { exercises: { next?: unknown }[] }[] } | null) =>
  program?.sessions[0]?.exercises[0]?.next;

describe('the mock backend, as the API', () => {
  it('computes the proposal once, applies it and undoes it (AC2, AC10, AC13)', async () => {
    const t = await setup();
    const first = await read(t);
    expect(first.adaptation).toMatchObject({
      weekStart: WEEK,
      status: 'proposed',
      changes: [{ kind: 'raise_weight', id: PRESS.id, fromKg: 60, toKg: 62.5 }],
    });
    expect(await read(t)).toEqual(first);
    const applied = await t.api.decideTrainingAdaptation(WEEK, {
      ...accept,
      changeIds: [PRESS.id],
    });
    expect(applied.adaptation.status).toBe('accepted');
    expect(nextOf(applied.program)).toMatchObject({ weightKg: 62.5, reps: 8 });
    expect((await t.api.program()).program).toEqual(applied.program);
    expect(await code(t.api.decideTrainingAdaptation(WEEK, { ...accept, changeIds: ['x'] }))).toBe(
      'adaptation_decided',
    );
    const undone = await t.api.undoTrainingAdaptation(WEEK);
    expect(undone.adaptation.status).toBe('proposed');
    expect(nextOf(undone.program)).toBeFalsy();
    expect(await code(t.api.undoTrainingAdaptation(WEEK))).toBe('adaptation_stale');
    const exported = await t.api.exportData();
    expect(exported.trainingAdaptations).toHaveLength(1);
    expect(exported.trainingAdaptations[0]).not.toHaveProperty('before');
  });

  it('runs one explanation a week, with its texts and pick on the proposal (AC7, AC8)', async () => {
    const t = await setup({ reps: STALL });
    expect((await read(t)).adaptation?.changes).toMatchObject([{ kind: 'swap', to: null }]);
    const started = await t.api.explainTrainingAdaptation(WEEK, {
      clientRequestId: id(9),
      locale: 'es',
    });
    t.later(1);
    const { adaptation } = await read(t);
    expect(adaptation?.texts?.summary?.cited).toEqual(['g-resistance-05']);
    expect(adaptation?.texts?.reasons).toHaveLength(1);
    expect(adaptation?.changes[0]).toMatchObject({ to: { label: expect.any(String) } });
    const again = await t.api.explainTrainingAdaptation(WEEK, {
      clientRequestId: id(10),
      locale: 'es',
    });
    expect(again.job.id).toBe(started.job.id);
  });

  it('keeps the proposal without texts when the job fails (AC9)', async () => {
    const t = await setup({ mock: { stepMs: 0, fail: 'ai_unavailable' } });
    await read(t);
    await t.api.explainTrainingAdaptation(WEEK, { clientRequestId: id(9), locale: 'es' });
    t.later(1);
    expect((await read(t)).adaptation).toMatchObject({ status: 'proposed', texts: null });
  });

  it('refuses the plan without it and an unknown week (AC1)', async () => {
    expect(await code(read(await setup({ plan: 'beta' })))).toBe('not_entitled');
    const t = await setup();
    const body = { decision: 'reject', today: TODAY } as const;
    expect(await code(t.api.decideTrainingAdaptation(WEEK, body))).toBe('not_found');
    expect(await code(t.api.decideTrainingAdaptation('2026-11-03', body))).toBe('validation_error');
  });
});

describe('the cache on the device', () => {
  const JOB: AiJob = {
    id: id(50),
    kind: 'training_adaptation',
    status: 'running',
    step: 'reading',
    failure: null,
    result: null,
    startedAt: NOW.toISOString(),
    finishedAt: null,
    seenAt: null,
  };

  it('reads a 202 and a 409 job_running, and follows the job', async () => {
    const answer = (status: number, body: unknown) =>
      createApiClient({
        baseUrl: 'https://api.test',
        fetchImpl: async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
      });
    const body = { clientRequestId: id(9), locale: 'es' } as const;
    expect(await answer(202, { job: JOB }).explainTrainingAdaptation(WEEK, body)).toEqual({
      status: 'started',
      job: JOB,
    });
    const running = { code: 'job_running', message: 'x', job: JOB };
    const api = answer(409, running);
    expect((await api.explainTrainingAdaptation(WEEK, body)).status).toBe('job_running');
    const queryClient = new QueryClient();
    await new MutationObserver(
      queryClient,
      explainAdaptationMutationOptions(api, queryClient),
    ).mutate({ weekStart: WEEK, ...body });
    expect(queryClient.getQueryData(aiJobKeys.job(JOB.id))).toEqual(JOB);
  });

  it('puts the routine and the lighter week of a decision in the cache', async () => {
    const t = await setup();
    const queryClient = new QueryClient();
    queryClient.setQueryData(adaptationKeys.current, await read(t));
    const observer = new MutationObserver(
      queryClient,
      decideAdaptationMutationOptions(t.api, queryClient),
    );
    await observer.mutate({ weekStart: WEEK, ...accept, changeIds: [PRESS.id] });
    const cached = queryClient.getQueryData<TrainingAdaptationResponse>(adaptationKeys.current);
    expect(cached).toMatchObject({ adaptation: { status: 'accepted' }, deload: null });
    expect(nextOf(queryClient.getQueryData(trainingKeys.program)!)).toMatchObject({
      weightKg: 62.5,
    });
  });

  it('reads the proposal and the routine again after a 409 (AC14)', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const api = {
      decideTrainingAdaptation: async () => {
        throw new ApiError(409, 'adaptation_stale', 'x');
      },
    };
    const observer = new MutationObserver(
      queryClient,
      decideAdaptationMutationOptions(api as never, queryClient),
    );
    await expect(
      observer.mutate({ weekStart: WEEK, decision: 'reject', today: TODAY }),
    ).rejects.toThrow();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: trainingKeys.program });
  });

  it('keeps the closed card closed for its week only (AC1)', async () => {
    const response = await read(await setup());
    const queryClient = new QueryClient();
    dismissAdaptation(queryClient, WEEK);
    const dismissed = queryClient.getQueryData<string>(adaptationKeys.dismissed)!;
    expect(adaptationToShow(response, dismissed)).toBeNull();
    expect(adaptationToShow(response, '2026-10-26')).not.toBeNull();
  });
});
