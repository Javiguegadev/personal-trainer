import {
  CONSENT_VERSION,
  type AiJob,
  type PlannedActivity,
  type PlanResponse,
  type Program,
  type WorkoutProgramAiRequest,
  type WorkoutProgramAiResult,
} from '@pt/contracts';
import { plannedSessionFor, planWorkoutRequest } from '@pt/core';
import { MutationObserver, QueryClient, type MutationKey } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { aiJobKeys, entitlementsKeys } from './ai-jobs';
import { ApiError, ApiTimeoutError, createApiClient, isApiError } from './client';
import { mealPlanJobCard } from './meal-plan-ai';
import { MOCK_PLAN_KEY } from './mock/ai-jobs';
import { createMockApiClient, type KeyValueStorage } from './mock/backend';
import { MOCK_EXERCISES } from './mock/exercises';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { MOCK_WORKOUT_PROGRAM_KEY } from './mock/workout-program-ai';
import { planKeys, planQueryOptions, planWriteVariables, registerPlanMutations } from './plan';
import { profileInput } from './test/fixtures';
import { programQueryOptions, registerTrainingMutations, trainingKeys } from './training';
import {
  workoutProgramAiFallback,
  workoutProgramAiResultOf,
  workoutProgramAiStartFailure,
  workoutProgramAiStartMutationOptions,
  workoutProgramJobCard,
  workoutProgramProposal,
  workoutProgramSave,
  workoutProgramUndo,
  type WorkoutProgramSave,
} from './workout-program-ai';

/** The AI program on the device (spec 030). */
const NOW = new Date('2026-12-17T10:00:00.000Z');
const TODAY = '2026-12-17';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const ana = mockUserFromEmail('ana@example.com');
const id = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function ids(start = 500): () => string {
  let n = start;
  return () => id(n++);
}

const request = (over: Partial<WorkoutProgramAiRequest> = {}): WorkoutProgramAiRequest => ({
  experience: 'intermediate',
  equipment: 'full_gym',
  injury: null,
  preference: '',
  locale: 'es',
  localDate: TODAY,
  clientRequestId: id(1),
  ...over,
});

const JOB: AiJob = {
  id: id(50),
  kind: 'workout_program',
  status: 'running',
  step: 'reading',
  failure: null,
  result: null,
  startedAt: NOW.toISOString(),
  finishedAt: null,
  seenAt: null,
};

/** Monday and Wednesday at 18:30, Friday without a time. */
const GYM: PlannedActivity = {
  kind: 'strength',
  label: null,
  sessionsPerWeek: 3,
  minutesPerSession: 60,
  intensity: 'moderate',
  days: [
    { weekday: 1, startMinute: 1110, isMatch: false },
    { weekday: 3, startMinute: 1110, isMatch: false },
    { weekday: 5, startMinute: null, isMatch: false },
  ],
};

const exercise = (key: string) => MOCK_EXERCISES.find((e) => e.key === key)!;

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

async function setup(
  options: { plan?: string; mock?: object; profile?: Partial<typeof profileInput> } = {},
) {
  const storage = memoryStorage();
  if (options.plan) storage.setItem(MOCK_PLAN_KEY, JSON.stringify({ plan: options.plan }));
  storage.setItem(MOCK_WORKOUT_PROGRAM_KEY, JSON.stringify(options.mock ?? { stepMs: 0 }));
  let now = NOW;
  const api = createMockApiClient({
    getAccessToken: async () => mockAccessToken(ana),
    now: () => now,
    storage,
  });
  await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  await api.updateProfile({
    ...profileInput,
    plannedActivities: [GYM],
    trainingFocus: 'hypertrophy',
    today: TODAY,
    ...options.profile,
  });
  return { api, later: (ms: number) => void (now = new Date(now.getTime() + ms)) };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Starts a job and runs it to its end; the result or a failure. */
async function run(t: Setup, over: Partial<WorkoutProgramAiRequest> = {}) {
  const started = await t.api.startWorkoutProgramAi(request(over));
  if (started.status !== 'started') throw new Error(started.status);
  t.later(1);
  return (await t.api.getAiJob(started.job.id)).job;
}

// ── The HTTP client ──────────────────────────────────────────────────────────────────────────────

describe('startWorkoutProgramAi (POST /me/workout-programs/ai)', () => {
  const answer = (status: number, body: unknown) =>
    createApiClient({
      baseUrl: 'https://api.test',
      fetchImpl: async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    });

  it('reads 202 as started, 409 job_running as the running job, 200 as the safety reply', async () => {
    expect(await answer(202, { job: JOB }).startWorkoutProgramAi(request())).toEqual({
      status: 'started',
      job: JOB,
    });
    const running = { code: 'job_running', message: 'running', job: JOB };
    expect(await answer(409, running).startWorkoutProgramAi(request())).toEqual({
      status: 'job_running',
      job: JOB,
    });
    const safety = { status: 'safety', kind: 'support', flagsChanged: false };
    expect(await answer(200, safety).startWorkoutProgramAi(request())).toEqual(safety);
  });

  it('names the refusals the form shows (AC3, AC4, AC6)', async () => {
    for (const [status, code] of [
      [403, 'not_entitled'],
      [403, 'programs_unavailable'],
      [400, 'injury_screen_required'],
      [429, 'ai_cap_reached'],
    ] as const) {
      const error = await answer(status, { code, message: code })
        .startWorkoutProgramAi(request())
        .catch((e: unknown) => e);
      expect(workoutProgramAiStartFailure(error)).toBe(code);
    }
    expect(workoutProgramAiStartFailure(new TypeError('Network request failed'))).toBe('network');
    expect(workoutProgramAiStartFailure(new ApiTimeoutError('/me/workout-programs/ai', 1))).toBe(
      'network',
    );
    expect(workoutProgramAiStartFailure(new ApiError(500, 'internal_error', 'x'))).toBe('other');
    expect(workoutProgramAiFallback('ai_cap_reached')).toBe('cap');
    expect(workoutProgramAiFallback('invalid_output')).toBe('failed');
  });

  it('caches the started job and reads the entitlements again', async () => {
    const queryClient = new QueryClient();
    const api = {
      startWorkoutProgramAi: vi.fn(async () => ({ status: 'started' as const, job: JOB })),
    };
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await new MutationObserver(
      queryClient,
      workoutProgramAiStartMutationOptions(api as never, queryClient),
    ).mutate(request());
    expect(queryClient.getQueryData(aiJobKeys.job(JOB.id))).toEqual(JOB);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: entitlementsKeys.entitlements });
  });
});

describe('workoutProgramJobCard (AC8)', () => {
  it('tells about a program job only, and reads one without a valid result as failed', () => {
    const running = { ...JOB, step: 'choosing' as const };
    expect(workoutProgramJobCard([], running)).toEqual({ kind: 'running', job: running });
    expect(mealPlanJobCard([], running)).toBeNull();
    const broken = { ...JOB, status: 'succeeded' as const, step: null, result: { x: 1 } };
    expect(workoutProgramJobCard([broken], undefined)).toEqual({ kind: 'failed', job: broken });
    expect(workoutProgramJobCard([{ ...broken, kind: 'meal_plan' }], undefined)).toBeNull();
  });
});

// ── The mock's job ───────────────────────────────────────────────────────────────────────────────

describe('mock backend: the AI program (spec 030)', () => {
  it('refuses a plan without AI programs with not_entitled', async () => {
    const t = await setup();
    const error = await t.api.startWorkoutProgramAi(request()).catch((e: unknown) => e);
    expect(isApiError(error, 'not_entitled')).toBe(true);
  });

  it('runs the job by the clock to a valid program on the gym days (AC8–AC10)', async () => {
    const t = await setup({ plan: 'beta_lab', mock: { stepMs: 1000 } });
    const started = await t.api.startWorkoutProgramAi(request());
    if (started.status !== 'started') throw new Error(started.status);
    expect(started.job).toMatchObject({ kind: 'workout_program', step: 'reading' });
    t.later(1000);
    expect((await t.api.getAiJob(started.job.id)).job.step).toBe('choosing');
    t.later(2000);
    const result = workoutProgramAiResultOf((await t.api.getAiJob(started.job.id)).job);
    expect(result?.program.sessions.length).toBe(2);
    expect(result?.schedule.map((d) => [d.weekday, d.startMinute])).toEqual([
      [1, 1110],
      [3, 1110],
      [5, null],
    ]);
    expect(result?.summary?.cited).toEqual(['g-frequency-01']);
    expect(result?.reasons).toHaveLength(2);
    // A second start while it runs, and the cap after it.
    const again = await t.api.startWorkoutProgramAi(request());
    expect(again).toMatchObject({ status: 'started', job: { id: started.job.id } });
    expect((await t.api.getEntitlements()).features.workout_program.remaining).toBeLessThan(
      (await t.api.getEntitlements()).features.workout_program.cap,
    );
  });

  it('leaves out the exercises of a knee that bothers, with no warning sign (AC6, AC7)', async () => {
    const t = await setup({ plan: 'beta_lab', profile: { injuries: 'rodilla' } });
    const missing = await t.api.startWorkoutProgramAi(request()).catch((e: unknown) => e);
    expect(isApiError(missing, 'injury_screen_required')).toBe(true);
    const job = await run(t, {
      clientRequestId: id(2),
      injury: { bothering: true, areas: ['knee'], signs: [], willSeeProfessional: null },
    });
    const result = workoutProgramAiResultOf(job)!;
    expect(result.injury.outcome).toBe('clear');
    const knee = new Set(
      MOCK_EXERCISES.filter((e) => e.loadAreas.includes('knee')).map((e) => e.id),
    );
    const picked = result.program.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.some((e) => e !== null && knee.has(e))).toBe(false);
  });

  it('stops for nerve signs in the lower back, and fails as the storage key says (AC6, AC13)', async () => {
    const t = await setup({
      plan: 'beta_lab',
      profile: { injuries: 'espalda' },
      mock: { stepMs: 0, fail: 'ai_unavailable' },
    });
    const stop = await t.api
      .startWorkoutProgramAi(
        request({
          injury: {
            bothering: true,
            areas: ['lower_back'],
            signs: ['nerve'],
            willSeeProfessional: null,
          },
        }),
      )
      .catch((e: unknown) => e);
    expect(isApiError(stop, 'programs_unavailable')).toBe(true);
    const failed = await run(t, { injury: { bothering: false } });
    expect(failed).toMatchObject({ status: 'failed', failure: 'ai_unavailable' });
    expect(workoutProgramAiResultOf(failed)).toBeNull();
  });

  it('stores the injury areas, and keeps a routine’s job only for its own program job (AC5, AC11)', async () => {
    const t = await setup({ plan: 'beta_lab' });
    await t.api.saveTrainingProfile({
      experience: 'beginner',
      equipment: 'full_gym',
      injuryAreas: ['knee'],
    });
    const me = await t.api.saveTrainingProfile({ experience: 'beginner', equipment: 'full_gym' });
    expect(me.profile?.injuryAreas).toEqual(['knee']);

    const job = await run(t);
    t.later(60_000);
    const body = (aiJobId: string | null) => ({
      name: 'Con IA',
      origin: 'ai' as const,
      templateKey: null,
      aiJobId,
      sessions: [
        {
          id: id(9),
          name: 'A',
          exercises: [
            {
              exerciseId: exercise('press-banca').id,
              sets: 3,
              repsMin: 8,
              repsMax: 12,
              durationS: null,
              restS: 90,
            },
          ],
        },
      ],
      recordedAt: at(30),
      locale: 'es' as const,
    });
    const kept = (await t.api.saveProgram(id(8), body(job.id))).program;
    expect(kept).toMatchObject({ origin: 'ai', aiJobId: job.id });
    const other = (await t.api.saveProgram(id(8), { ...body(id(77)), recordedAt: at(40) })).program;
    expect(other).toMatchObject({ origin: 'user', aiJobId: null });
  });
});

// ── The proposal, the save and the undo ──────────────────────────────────────────────────────────

describe('workoutProgramProposal (AC10)', () => {
  const result = {
    program: {
      name: 'Torso y pierna',
      sessions: [
        { id: id(1), name: 'Torso', exercises: [] },
        { id: id(2), name: 'Pierna', exercises: [] },
      ],
    },
    schedule: [
      { weekday: 1, sessionId: id(1), startMinute: 1110, minutes: 60 },
      { weekday: 3, sessionId: id(2), startMinute: null, minutes: 60 },
    ],
    reasons: [{ sessionId: id(2), text: 'Pierna' }],
  } satisfies Pick<WorkoutProgramAiResult, 'program' | 'schedule' | 'reasons'>;

  it('gives the routine and its sessions new ids, and the schedule and reasons follow', () => {
    const proposal = workoutProgramProposal(result, { jobId: JOB.id, newId: ids(700) });
    const [torso, legs] = proposal.draft.sessions;
    expect(proposal.draft).toMatchObject({ origin: 'ai', aiJobId: JOB.id, templateKey: null });
    expect([proposal.draft.id, torso?.id, legs?.id]).not.toContain(id(1));
    expect(proposal.schedule.map((d) => d.sessionId)).toEqual([torso?.id, legs?.id]);
    expect(proposal.reasons).toEqual([{ sessionId: legs?.id, text: 'Pierna' }]);
  });

  it('makes the fallback a template routine without a job (D7)', () => {
    const proposal = workoutProgramProposal(result, { jobId: null, newId: ids(700) });
    expect(proposal.draft).toMatchObject({ origin: 'template', aiJobId: null });
  });
});

describe('"Guardar programa" and "Deshacer" through the training queue (AC11, AC12)', () => {
  async function world() {
    const t = await setup({ plan: 'beta_lab' });
    const job = await run(t);
    const result = workoutProgramAiResultOf(job)!;
    t.later(10 * 60_000);
    // The current routine, with a planned session on Friday, and a free session on Monday.
    const old: Program = (
      await t.api.saveProgram(id(100), {
        name: 'Mi rutina',
        origin: 'user',
        templateKey: null,
        aiJobId: null,
        sessions: [
          {
            id: id(101),
            name: 'Rutina A',
            exercises: [
              {
                exerciseId: exercise('curl-barra').id,
                sets: 3,
                repsMin: 10,
                repsMax: 12,
                durationS: null,
                restS: 60,
              },
            ],
          },
        ],
        recordedAt: at(10),
        locale: 'es',
      })
    ).program!;
    await t.api.savePlanWorkoutChanges(
      planWorkoutRequest(
        {
          upserts: [
            plannedSessionFor(
              { type: 'program', session: { id: id(101), name: 'Rutina A' } },
              { id: id(110), localDate: '2026-12-18', startMinute: null, recordedAt: at(20) },
            ),
            plannedSessionFor(
              { type: 'free', name: 'Pierna libre' },
              { id: id(111), localDate: '2026-12-21', startMinute: 600, recordedAt: at(20) },
            ),
          ],
          deletes: [],
        },
        'es',
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    registerTrainingMutations(queryClient, t.api);
    registerPlanMutations(queryClient, t.api);
    await queryClient.fetchQuery(programQueryOptions(t.api));
    const plan = await queryClient.fetchQuery(planQueryOptions(t.api, TODAY));
    // As the hook does: every write fired at once, in order; the queue sends them one at a time.
    const send = (key: MutationKey, variables: unknown) =>
      new MutationObserver(queryClient, { mutationKey: key }).mutate(variables as never);
    const stored = () => t.api.getPlan({ from: TODAY, to: '2027-01-10' });
    return { t, job, result, old, plan, queryClient, send, stored };
  }

  const ofContainer = (plan: PlanResponse, containerId: string) =>
    plan.workouts.filter((w) => w.containerId === containerId);

  it('replaces the routine, plans its sessions in an AI container, and the undo brings all back', async () => {
    const { t, job, result, old, plan, queryClient, send, stored } = await world();
    const proposal = workoutProgramProposal(result, { jobId: job.id, newId: ids(700) });
    const saved: WorkoutProgramSave = workoutProgramSave({
      draft: proposal.draft,
      schedule: proposal.schedule,
      previous: old,
      planned: plan.workouts,
      exercises: MOCK_EXERCISES,
      today: TODAY,
      locale: 'es',
      recordedAt: at(60),
      newId: ids(800),
    });
    expect(saved.deletePrevious).toEqual({ id: old.id, recordedAt: at(60) });
    expect(saved.save.request).toMatchObject({ origin: 'ai', aiJobId: job.id });
    const container = saved.placements.container!;
    expect(container).toMatchObject({ kind: 'training', origin: 'ai', aiJobId: job.id });
    expect(container.toDate).toBe('2027-01-10');

    await Promise.all([
      send(trainingKeys.deleteProgram, saved.deletePrevious),
      send(trainingKeys.saveProgram, saved.save),
      ...planWriteVariables(saved.placements.changes, 'es').workouts.map((v) =>
        send(planKeys.saveWorkouts, v),
      ),
    ]);
    expect((await t.api.program()).program).toMatchObject({
      id: proposal.draft.id,
      origin: 'ai',
      aiJobId: job.id,
    });
    const after = await stored();
    expect(after.containers?.map((c) => c.id)).toEqual([container.id]);
    const placed = ofContainer(after, container.id);
    // Mon, Wed and Fri until Sunday 10 January, but Monday the 21st (its free session stays).
    expect(placed.map((w) => w.localDate)).toEqual([
      '2026-12-18',
      '2026-12-23',
      '2026-12-25',
      '2026-12-28',
      '2026-12-30',
      '2027-01-01',
      '2027-01-04',
      '2027-01-06',
      '2027-01-08',
    ]);
    const newSessions = new Set(proposal.draft.sessions.map((s) => s.id));
    expect(placed.every((w) => w.origin === 'ai' && newSessions.has(w.programSessionId!))).toBe(
      true,
    );
    expect(placed.find((w) => w.localDate === '2026-12-23')?.startMinute).toBe(1110);
    expect(after.workouts.find((w) => w.id === id(110))).toBeUndefined();
    expect(after.workouts.find((w) => w.id === id(111))?.name).toBe('Pierna libre');

    const undo = workoutProgramUndo(saved, {
      recordedAt: at(90),
      locale: 'es',
      exercises: MOCK_EXERCISES,
    });
    await Promise.all([
      send(trainingKeys.deleteProgram, undo.deleteNew),
      send(trainingKeys.saveProgram, undo.restorePrevious),
      ...planWriteVariables(undo.plan, 'es').workouts.map((v) => send(planKeys.saveWorkouts, v)),
    ]);
    expect((await t.api.program()).program).toMatchObject({ id: old.id, name: 'Mi rutina' });
    expect(queryClient.getQueryData<Program | null>(trainingKeys.program)?.id).toBe(old.id);
    const back = await stored();
    expect(back.containers).toEqual([]);
    expect(ofContainer(back, container.id)).toEqual([]);
    expect(back.workouts.map((w) => [w.id, w.programSessionId])).toEqual([
      [id(110), id(101)],
      [id(111), null],
    ]);
  });

  it('places the fallback in a container of the app, without a previous routine to delete (D7)', async () => {
    const { result, plan } = await world();
    const proposal = workoutProgramProposal(result, { jobId: null, newId: ids(700) });
    const saved = workoutProgramSave({
      draft: proposal.draft,
      schedule: proposal.schedule,
      previous: null,
      planned: plan.workouts,
      exercises: MOCK_EXERCISES,
      today: TODAY,
      locale: 'es',
      recordedAt: at(60),
      newId: ids(800),
    });
    expect(saved.deletePrevious).toBeNull();
    expect(saved.save.request).toMatchObject({ origin: 'template', aiJobId: null });
    expect(saved.placements.container).toMatchObject({ origin: 'menu', aiJobId: null });
    expect(
      workoutProgramUndo(saved, { recordedAt: at(90), locale: 'es', exercises: [] }),
    ).toMatchObject({
      restorePrevious: null,
    });
  });
});
