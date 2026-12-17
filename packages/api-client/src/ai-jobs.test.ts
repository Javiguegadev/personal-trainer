import {
  AI_JOB_LIMITS,
  CONSENT_VERSION,
  type AiJob,
  type Food,
  type PlannedMealItem,
  type PlanResponse,
  type PlanMealChangesResponse,
} from '@pt/contracts';
import { menuContainer, plannedMealItemFromUpsert, removeContainerChanges } from '@pt/core';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  afterCapRefusal,
  aiJobKeys,
  aiJobPollInterval,
  aiJobQueryOptions,
  entitlementsKeys,
  entitlementsQueryOptions,
  withoutSeenJob,
} from './ai-jobs';
import { createApiClient, isApiError, isCapRefusal } from './client';
import { MOCK_PLAN_KEY, type MockAiJob } from './mock/ai-jobs';
import { createMockApiClient, MOCK_DB_KEY, type KeyValueStorage } from './mock/backend';
import { MOCK_CATALOG, toMockFood } from './mock/foods';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import {
  planKeys,
  planQueryOptions,
  planWriteVariables,
  registerPlanMutations,
  withPlanContainers,
  type SavePlanMealsVariables,
} from './plan';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const TODAY = '2026-12-17';
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000).toISOString();
const id = (n: number) => `28000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ana = mockUserFromEmail('ana@example.com');

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

async function setup(options: { plan?: string; jobs?: MockAiJob[]; now?: () => Date } = {}) {
  const storage = memoryStorage();
  if (options.plan) storage.setItem(MOCK_PLAN_KEY, JSON.stringify({ plan: options.plan }));
  const onCapRefusal = vi.fn();
  const make = () =>
    createMockApiClient({
      getAccessToken: async () => mockAccessToken(ana),
      now: options.now ?? (() => NOW),
      storage,
      onCapRefusal,
    });
  const first = make();
  await first.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
  if (!options.jobs) return { api: first, storage, onCapRefusal };
  // No route starts a job yet (specs 025c, 030): they are put in the stored mock database.
  const db = JSON.parse(storage.getItem(MOCK_DB_KEY)!) as Record<string, { aiJobs: MockAiJob[] }>;
  db[ana.userId]!.aiJobs = options.jobs;
  storage.setItem(MOCK_DB_KEY, JSON.stringify(db));
  return { api: make(), storage, onCapRefusal };
}

function job(n: number, fields: Partial<MockAiJob> = {}): MockAiJob {
  return {
    id: id(n),
    kind: 'meal_plan',
    status: 'running',
    step: 'reading',
    failure: null,
    result: null,
    startedAt: at(-60),
    finishedAt: null,
    seenAt: null,
    input: { days: 7 },
    snapshot: null,
    createdAt: at(-60),
    clientRequestId: id(900 + n),
    ...fields,
  };
}

const finished = (n: number, finishedAt: string, fields: Partial<MockAiJob> = {}) =>
  job(n, { status: 'succeeded', step: null, result: { ok: true }, finishedAt, ...fields });

describe('mock backend: entitlements (spec 028 AC8, AC10)', () => {
  it('gives beta without the plan key: no premium use, the standard caps left today', async () => {
    const { api } = await setup();
    await api.draftFromText({ text: 'dos huevos', locale: 'es' });
    const view = await api.getEntitlements();
    expect(view.plan).toBe('beta');
    expect(view.premium).toBe(false);
    expect(view.mealPlanMode).toBe('core');
    expect(view.features.meal_plan).toEqual({ cap: 0, remaining: 0 });
    expect(view.features.meal_text.remaining).toBe(view.features.meal_text.cap - 1);
  });

  it('reads the plan key, and counts the day’s jobs but those failed with budget', async () => {
    const { api } = await setup({
      plan: 'beta_lab',
      jobs: [
        finished(1, at(-30)),
        job(2, { status: 'failed', step: null, failure: 'budget', finishedAt: at(-20) }),
        job(3, { status: 'failed', step: null, failure: 'timeout', finishedAt: at(-10) }),
        finished(4, at(-86_400 * 2), { createdAt: at(-86_400 * 2) }),
      ],
    });
    const view = await api.getEntitlements();
    expect(view.plan).toBe('beta_lab');
    expect(view.premium).toBe(true);
    expect(view.features.meal_plan).toEqual({ cap: 5, remaining: 3 });
    expect(view.features.workout_program).toEqual({ cap: 5, remaining: 5 });
  });

  it('falls back to beta for an unknown plan in the key', async () => {
    const { api } = await setup({ plan: 'gold' });
    expect((await api.getEntitlements()).plan).toBe('beta');
  });
});

describe('mock backend: AI jobs (spec 028 AC3–AC5, AC18)', () => {
  it('reads a running job, and one past 300 s as failed with timeout (AC3)', async () => {
    const stale = AI_JOB_LIMITS.staleMs / 1000 + 1;
    const { api } = await setup({
      jobs: [job(1), job(2, { startedAt: at(-stale), createdAt: at(-stale) })],
    });
    expect((await api.getAiJob(id(1))).job).toMatchObject({ status: 'running', step: 'reading' });
    expect((await api.getAiJob(id(2))).job).toMatchObject({
      status: 'failed',
      failure: 'timeout',
      step: null,
    });
    const missing = await api.getAiJob(id(3)).catch((e: unknown) => e);
    expect(isApiError(missing, 'not_found')).toBe(true);
  });

  it('lists the unseen jobs of the last 24 h, newest first, until marked seen (AC4)', async () => {
    const { api } = await setup({
      jobs: [
        finished(1, at(-3600), { startedAt: at(-3700) }),
        finished(2, at(-600), { startedAt: at(-700) }),
        finished(3, at(-86_400 - 60), { startedAt: at(-86_400 - 120) }),
        finished(4, at(-60), { seenAt: at(-30) }),
        job(5),
      ],
    });
    expect((await api.listUnseenAiJobs()).jobs.map((j) => j.id)).toEqual([id(2), id(1)]);
    await api.markAiJobSeen(id(2));
    await api.markAiJobSeen(id(2));
    expect((await api.listUnseenAiJobs()).jobs.map((j) => j.id)).toEqual([id(1)]);
    expect((await api.getAiJob(id(2))).job.seenAt).toBe(NOW.toISOString());
  });

  it('cancels a running job, and refuses one that finished with 409 job_finished (AC5)', async () => {
    const { api } = await setup({ jobs: [job(1), finished(2, at(-10))] });
    expect((await api.cancelAiJob(id(1))).job).toMatchObject({
      status: 'cancelled',
      step: null,
      finishedAt: NOW.toISOString(),
    });
    const late = await api.cancelAiJob(id(2)).catch((e: unknown) => e);
    expect(isApiError(late, 'job_finished') && late.status).toBe(409);
  });

  it('exports the jobs with their input, without the request id (AC18)', async () => {
    const { api } = await setup({ jobs: [finished(1, at(-10))] });
    const { aiJobs } = await api.exportData();
    expect(aiJobs).toEqual([
      expect.objectContaining({ id: id(1), input: { days: 7 }, createdAt: at(-60) }),
    ]);
    expect(aiJobs[0]).not.toHaveProperty('clientRequestId');
  });

  it('tells the app when a capped route refuses the call (AC10)', async () => {
    const { api, onCapRefusal } = await setup({ plan: 'beta' });
    // Spend the day's meal sentences, then one more.
    const error = await (async () => {
      for (;;) await api.draftFromText({ text: 'dos huevos', locale: 'es' });
    })().catch((e: unknown) => e);
    expect(isApiError(error, 'ai_cap_reached')).toBe(true);
    expect(onCapRefusal).toHaveBeenCalledOnce();
  });
});

describe('the real client (spec 028 AC10)', () => {
  const answer = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('calls onCapRefusal on 429 ai_cap_reached and 403 not_entitled, not on other errors', async () => {
    const onCapRefusal = vi.fn();
    const make = (fetchImpl: typeof fetch) =>
      createApiClient({ baseUrl: 'http://api.test', onCapRefusal, fetchImpl });
    const capped = await make(answer(429, { code: 'ai_cap_reached', message: 'cap' }))
      .getEntitlements()
      .catch((e: unknown) => e);
    expect(isCapRefusal(capped)).toBe(true);
    await make(answer(403, { code: 'not_entitled', message: 'plan' }))
      .getAiJob(id(1))
      .catch(() => {});
    await make(answer(404, { code: 'not_found', message: 'gone' }))
      .getAiJob(id(1))
      .catch(() => {});
    expect(onCapRefusal).toHaveBeenCalledTimes(2);
  });

  it('reads, lists, marks and cancels jobs at their paths', async () => {
    const running: AiJob = {
      id: id(1),
      kind: 'meal_plan',
      status: 'running',
      step: 'choosing',
      failure: null,
      result: null,
      startedAt: at(-5),
      finishedAt: null,
      seenAt: null,
    };
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      const { pathname, search } = new URL(String(url));
      calls.push(`${init?.method ?? 'GET'} ${pathname}${search}`);
      if (pathname.endsWith('/seen')) return new Response(null, { status: 204 });
      if (search) return new Response(JSON.stringify({ jobs: [running] }), { status: 200 });
      return new Response(JSON.stringify({ job: running }), { status: 200 });
    });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl });
    await api.getAiJob(id(1));
    await api.listUnseenAiJobs();
    await api.markAiJobSeen(id(1));
    await api.cancelAiJob(id(1));
    expect(calls).toEqual([
      `GET /me/ai-jobs/${id(1)}`,
      'GET /me/ai-jobs?unseen=true',
      `POST /me/ai-jobs/${id(1)}/seen`,
      `POST /me/ai-jobs/${id(1)}/cancel`,
    ]);
  });
});

describe('job and entitlement queries (spec 028 AC3, AC4, AC10)', () => {
  it('polls every 2 s while the job runs, never once it finished', () => {
    expect(aiJobPollInterval(undefined)).toBe(false);
    expect(aiJobPollInterval({ status: 'running' } as AiJob)).toBe(AI_JOB_LIMITS.pollMs);
    for (const status of ['succeeded', 'failed', 'cancelled'] as const) {
      expect(aiJobPollInterval({ status } as AiJob)).toBe(false);
    }
  });

  it('does not read a job before there is one', async () => {
    const { api } = await setup();
    const spy = vi.spyOn(api, 'getAiJob');
    const queryClient = new QueryClient();
    const options = aiJobQueryOptions(api, null);
    expect(options.queryKey).toEqual(aiJobKeys.job(''));
    await queryClient.prefetchQuery(options);
    expect(spy).not.toHaveBeenCalled();
  });

  it('reads the entitlements again after a refusal, and drops a seen job at once', async () => {
    const { api } = await setup({ jobs: [finished(1, at(-10))] });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await queryClient.fetchQuery(entitlementsQueryOptions(api));
    const spy = vi.spyOn(api, 'getEntitlements');
    const observer = queryClient.getQueryCache().find({ queryKey: entitlementsKeys.entitlements });
    expect(observer?.state.isInvalidated).toBe(false);
    await afterCapRefusal(queryClient);
    expect(queryClient.getQueryState(entitlementsKeys.entitlements)?.isInvalidated).toBe(true);
    // Not observed: it is read again when a screen asks for it.
    expect(spy).not.toHaveBeenCalled();

    queryClient.setQueryData(aiJobKeys.unseen, (await api.listUnseenAiJobs()).jobs);
    withoutSeenJob(queryClient, id(1));
    expect(queryClient.getQueryData(aiJobKeys.unseen)).toEqual([]);
  });
});

// ── Plan containers (spec 028 AC14–AC17) ────────────────────────────────────────────────────────────

const egg: Food = toMockFood(
  MOCK_CATALOG.find((f) => f.key === 'd-huevo')!,
  'es',
);

function plannedEgg(n: number, localDate: string, containerId: string | null = null) {
  const row = plannedMealItemFromUpsert(
    {
      kind: 'food',
      id: id(n),
      foodId: egg.id,
      portion: { kind: 'serving', servingId: egg.servings[0]!.id, servings: 2 },
      localDate,
      mealType: 'dinner',
      recordedAt: at(60),
      ...(containerId ? { containerId } : {}),
    },
    egg,
  );
  if ('error' in row) throw new Error(row.error);
  return row;
}

async function planner() {
  const { api } = await setup();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  registerPlanMutations(queryClient, api);
  const saveMeals = (variables: SavePlanMealsVariables) =>
    new MutationObserver<PlanMealChangesResponse, unknown, SavePlanMealsVariables>(queryClient, {
      mutationKey: planKeys.saveMeals,
    }).mutate(variables);
  return {
    api,
    queryClient,
    load: () => queryClient.fetchQuery(planQueryOptions(api, TODAY)),
    cached: () => queryClient.getQueryData<PlanResponse>(planKeys.plan),
    save: (changes: Parameters<typeof planWriteVariables>[0]) =>
      Promise.all(planWriteVariables(changes, 'es').mealItems.map(saveMeals)),
  };
}

const menu = menuContainer(id(100), ['2026-12-19', '2026-12-18'], at(30));
const withMenu = (items: PlannedMealItem[], containers = [menu]) => ({
  mealItems: { upserts: items, deletes: [], containers },
  workouts: { upserts: [], deletes: [] },
});

describe('plan containers (spec 028 AC14–AC17)', () => {
  it('keeps containers in the API order, written and removed', () => {
    const plan: PlanResponse = { mealItems: [], workouts: [] };
    const later = menuContainer(id(101), ['2026-12-25'], at(30));
    const both = withPlanContainers(plan, [later, menu], new Set());
    expect(both.containers?.map((c) => c.id)).toEqual([id(100), id(101)]);
    expect(withPlanContainers(both, [], new Set([id(100)])).containers).toEqual([later]);
    expect(withPlanContainers(plan, [], new Set())).toBe(plan);
  });

  it('shows the menu and its rows at once, then stores them with the origin menu (AC14, AC17)', async () => {
    const { api, load, cached, save } = await planner();
    await load();
    const pending = save(
      withMenu([plannedEgg(1, '2026-12-18', menu.id), plannedEgg(2, '2026-12-19', menu.id)]),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cached()?.containers).toEqual([menu]);
    await pending;
    const stored = await api.getPlan({ from: TODAY, to: '2026-12-27' });
    expect(stored.containers).toEqual([menu]);
    expect(stored.mealItems.map((i) => [i.containerId, i.origin])).toEqual([
      [menu.id, 'menu'],
      [menu.id, 'menu'],
    ]);
    // A row added by hand to a menu day stays manual; an edit keeps the row's container.
    await save(withMenu([plannedEgg(3, '2026-12-18')], []));
    await save(withMenu([{ ...plannedEgg(1, '2026-12-20'), recordedAt: at(90) }], []));
    const after = await api.getPlan({ from: TODAY, to: '2026-12-27' });
    expect(after.mealItems.map((i) => [i.id, i.containerId, i.origin])).toEqual([
      [id(3), null, 'manual'],
      [id(2), menu.id, 'menu'],
      [id(1), menu.id, 'menu'],
    ]);
  });

  it('removes the menu’s pending rows and the menu, and an undo brings both back (AC16)', async () => {
    const { api, load, cached, save } = await planner();
    const rows = [plannedEgg(1, '2026-12-18', menu.id), plannedEgg(2, '2026-12-19', menu.id)];
    await save(withMenu(rows));
    await load();
    const removal = removeContainerChanges(menu, cached()!.mealItems, [], at(120));
    expect(removal.count).toBe(2);
    await save(removal.changes);
    expect(cached()?.containers).toEqual([]);
    expect((await api.getPlan({ from: TODAY, to: '2026-12-27' })).containers).toEqual([]);

    const undo = {
      ...removal.undo,
      mealItems: {
        ...removal.undo.mealItems,
        upserts: removal.undo.mealItems.upserts.map((r) => ({ ...r, recordedAt: at(180) })),
        containers: [{ ...menu, recordedAt: at(180) }],
      },
    };
    await save(undo);
    const back = await api.getPlan({ from: TODAY, to: '2026-12-27' });
    expect(back.containers?.map((c) => c.id)).toEqual([menu.id]);
    expect(back.mealItems.map((i) => [i.id, i.origin])).toEqual([
      [id(1), 'menu'],
      [id(2), 'menu'],
    ]);
  });

  it('refuses an unknown container and one of the wrong kind, and undoes the cache (AC15)', async () => {
    const { api, load, cached, save, queryClient } = await planner();
    await load();
    const error = await save(withMenu([plannedEgg(1, '2026-12-18', id(555))], [])).catch(
      (e: unknown) => e,
    );
    expect(isApiError(error) && error.fields).toEqual({ 'upserts.0.containerId': 'not_found' });
    expect(cached()?.mealItems).toEqual([]);
    expect(queryClient.getQueryData(planKeys.rejected)).toMatchObject({ kind: 'meals' });

    const wrongKind = await api
      .savePlanMealChanges({
        locale: 'es',
        upserts: [],
        containers: [{ ...menu, kind: 'training' }],
      })
      .catch((e: unknown) => e);
    expect(isApiError(wrongKind) && wrongKind.fields).toEqual({ 'containers.0.kind': 'invalid' });
    // A container of the write that the API refused leaves the cache again.
    const refused = await save(withMenu([plannedEgg(2, '2026-12-18', id(556))])).catch(
      (e: unknown) => e,
    );
    expect(isApiError(refused)).toBe(true);
    expect(cached()?.containers).toEqual([]);
  });

  it('drops the AI job of a container that is not the user’s (D6) and exports containers', async () => {
    const { api } = await planner();
    const aiPlan = { ...menu, origin: 'ai' as const, aiJobId: id(700) };
    await api.savePlanMealChanges({ locale: 'es', upserts: [], containers: [aiPlan] });
    const { plan } = await api.exportData();
    expect(plan.containers).toEqual([{ ...aiPlan, aiJobId: null, deletedAt: null }]);
  });
});
