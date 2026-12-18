import {
  CONSENT_VERSION,
  MealPlanAiResultSchema,
  type AiJob,
  type MealPlanAiRequest,
} from '@pt/contracts';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { aiJobKeys, entitlementsKeys } from './ai-jobs';
import { ApiError, ApiTimeoutError, createApiClient, isApiError } from './client';
import { meKey } from './keys';
import {
  mealPlanAiFallback,
  mealPlanAiResultOf,
  mealPlanAiStartFailure,
  mealPlanAiStartMutationOptions,
  mealPlanJobCard,
} from './meal-plan-ai';
import { MOCK_PLAN_KEY } from './mock/ai-jobs';
import { createMockApiClient, type KeyValueStorage } from './mock/backend';
import { mockAccessToken, mockUserFromEmail } from './mock/identity';
import { MOCK_MEAL_PLAN_KEY } from './mock/meal-plan-ai';
import { profileInput } from './test/fixtures';

/** The AI menu on the device (spec 025 part c). */
const NOW = new Date('2026-12-17T10:00:00.000Z');
const TODAY = '2026-12-17';
const ana = mockUserFromEmail('ana@example.com');
const id = (n: number) => `25c00000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const request = (over: Partial<MealPlanAiRequest> = {}): MealPlanAiRequest => ({
  days: ['2026-12-18', '2026-12-19'],
  mealsPerDay: 4,
  maxPrepMinutes: null,
  useOwnRecipes: false,
  seed: 0,
  preference: 'cenas rápidas',
  locale: 'es',
  localDate: TODAY,
  clientRequestId: id(1),
  ...over,
});

const JOB: AiJob = {
  id: id(50),
  kind: 'meal_plan',
  status: 'running',
  step: 'reading',
  failure: null,
  result: null,
  startedAt: NOW.toISOString(),
  finishedAt: null,
  seenAt: null,
};

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

describe('startMealPlanAi (POST /me/meal-plans/ai)', () => {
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
    expect(await answer(202, { job: JOB }).startMealPlanAi(request())).toEqual({
      status: 'started',
      job: JOB,
    });
    const running = { code: 'job_running', message: 'running', job: JOB };
    expect(await answer(409, running).startMealPlanAi(request())).toEqual({
      status: 'job_running',
      job: JOB,
    });
    const safety = { status: 'safety', kind: 'support', flagsChanged: true };
    expect(await answer(200, safety).startMealPlanAi(request())).toEqual(safety);
  });

  it('rejects with the refusals the screen turns into the free plan (AC12)', async () => {
    for (const [status, code] of [
      [403, 'not_entitled'],
      [403, 'menus_unavailable'],
      [429, 'ai_cap_reached'],
    ] as const) {
      const error = await answer(status, { code, message: code })
        .startMealPlanAi(request())
        .catch((e: unknown) => e);
      expect(isApiError(error, code)).toBe(true);
      expect(mealPlanAiStartFailure(error)).toBe(code);
    }
    expect(mealPlanAiStartFailure(new TypeError('Network request failed'))).toBe('network');
    expect(mealPlanAiStartFailure(new ApiTimeoutError('/me/meal-plans/ai', 1000))).toBe('network');
    expect(mealPlanAiStartFailure(new ApiError(500, 'internal_error', 'x'))).toBe('other');
  });
});

describe('mealPlanAiFallback', () => {
  it('gives the line of the free plan shown in place of the AI menu (AC12)', () => {
    const cases = [
      ['ai_cap_reached', 'cap'],
      ['not_entitled', 'not_entitled'],
      ['network', 'network'],
      ['other', 'failed'],
      ['budget', 'unavailable'],
      ['ai_unavailable', 'unavailable'],
      ['invalid_output', 'failed'],
      ['timeout', 'failed'],
      ['error', 'failed'],
      [null, 'failed'],
    ] as const;
    for (const [failure, line] of cases) {
      expect(mealPlanAiFallback(failure), String(failure)).toBe(line);
    }
  });
});

describe('mealPlanJobCard', () => {
  const RESULT = {
    request: {
      days: ['2026-12-18'],
      mealsPerDay: 4,
      maxPrepMinutes: null,
      useOwnRecipes: false,
      seed: 0,
    },
    plan: { days: [], notes: [] },
    reasons: [],
    replaced: 0,
    preferenceRules: { allergies: [], dietType: null },
    restrictionAsked: false,
  };
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000).toISOString();
  const job = (n: number, over: Partial<AiJob>): AiJob => ({
    ...JOB,
    id: id(n),
    startedAt: at(n),
    status: 'succeeded',
    step: null,
    result: RESULT,
    finishedAt: at(n + 1),
    ...over,
  });

  it('tells about the followed job while it runs, then the newest unseen finished one', () => {
    const running = job(9, { status: 'running', step: 'choosing', result: null, finishedAt: null });
    expect(mealPlanJobCard([job(1, {})], running)).toEqual({ kind: 'running', job: running });
    const ready = job(2, {});
    expect(mealPlanJobCard([job(1, {}), ready], undefined)).toEqual({
      kind: 'ready',
      job: ready,
      result: RESULT,
    });
    // The followed job as last read wins over the list's copy of it.
    const finished = job(9, {});
    expect(mealPlanJobCard([running, job(1, {})], finished)?.job).toBe(finished);
  });

  it('reads a failed job, or one without a valid result, as failed', () => {
    const failed = job(3, { status: 'failed', failure: 'ai_unavailable', result: null });
    expect(mealPlanJobCard([failed], undefined)).toEqual({ kind: 'failed', job: failed });
    const broken = job(4, { result: { plan: 'nope' } });
    expect(mealPlanJobCard([broken], undefined)).toEqual({ kind: 'failed', job: broken });
  });

  it('never tells about a cancelled, seen or other kind of job', () => {
    expect(mealPlanJobCard([job(1, { status: 'cancelled', result: null })], undefined)).toBeNull();
    expect(mealPlanJobCard([], job(2, { seenAt: at(5) }))).toBeNull();
    expect(mealPlanJobCard([job(3, { kind: 'workout_program' })], undefined)).toBeNull();
    expect(mealPlanJobCard(undefined, undefined)).toBeNull();
  });
});

describe('mealPlanAiStartMutationOptions', () => {
  it('caches the job for useAiJob and reads the entitlements again', async () => {
    const queryClient = new QueryClient();
    const api = { startMealPlanAi: vi.fn(async () => ({ status: 'started' as const, job: JOB })) };
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const observer = new MutationObserver(
      queryClient,
      mealPlanAiStartMutationOptions(api as never, queryClient),
    );
    await observer.mutate(request());
    expect(queryClient.getQueryData(aiJobKeys.job(JOB.id))).toEqual(JOB);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: entitlementsKeys.entitlements });
  });

  it('reads /me again after a safety reply that raised a flag', async () => {
    const queryClient = new QueryClient();
    const api = {
      startMealPlanAi: vi.fn(async () => ({
        status: 'safety' as const,
        kind: 'support' as const,
        flagsChanged: true,
      })),
    };
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const observer = new MutationObserver(
      queryClient,
      mealPlanAiStartMutationOptions(api as never, queryClient),
    );
    await observer.mutate(request());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: meKey });
  });
});

describe('mock backend: the AI menu (spec 025 part c)', () => {
  async function setup(options: { plan?: string; mock?: object; profile?: object } = {}) {
    const storage = memoryStorage();
    if (options.plan) storage.setItem(MOCK_PLAN_KEY, JSON.stringify({ plan: options.plan }));
    if (options.mock) storage.setItem(MOCK_MEAL_PLAN_KEY, JSON.stringify(options.mock));
    let now = NOW;
    const api = createMockApiClient({
      getAccessToken: async () => mockAccessToken(ana),
      now: () => now,
      storage,
    });
    await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
    await api.updateProfile({ ...profileInput, today: TODAY, ...options.profile });
    return { api, later: (ms: number) => void (now = new Date(now.getTime() + ms)) };
  }

  it('refuses a plan without AI menus with not_entitled', async () => {
    const { api } = await setup();
    const error = await api.startMealPlanAi(request()).catch((e: unknown) => e);
    expect(isApiError(error, 'not_entitled')).toBe(true);
  });

  it('runs the job by the clock: reading, choosing, checking, then a valid result', async () => {
    const { api, later } = await setup({ plan: 'beta_lab', mock: { stepMs: 1000 } });
    const started = await api.startMealPlanAi(request());
    if (started.status !== 'started') throw new Error(started.status);
    expect(started.job).toMatchObject({ kind: 'meal_plan', status: 'running', step: 'reading' });
    later(1000);
    expect((await api.getAiJob(started.job.id)).job.step).toBe('choosing');
    later(1000);
    expect((await api.getAiJob(started.job.id)).job.step).toBe('checking');
    later(1000);
    const done = (await api.getAiJob(started.job.id)).job;
    expect(done).toMatchObject({ status: 'succeeded', step: null, failure: null });
    const result = MealPlanAiResultSchema.parse(done.result);
    expect(mealPlanAiResultOf(done)).toEqual(result);
    expect(result.plan.days.map((d) => d.localDate)).toEqual(request().days);
    for (const day of result.plan.days) expect(day.slots).toHaveLength(4);
    expect(result.reasons.length).toBeGreaterThan(0);
    // The same request id finds the same job; the next one counts against the cap.
    const again = await api.startMealPlanAi(request());
    expect(again).toMatchObject({ status: 'started', job: { id: started.job.id } });
    expect((await api.getEntitlements()).features.meal_plan.remaining).toBe(4);
  });

  it('answers job_running while one runs, and fails as the storage key says', async () => {
    const { api, later } = await setup({
      plan: 'beta_premium',
      mock: { stepMs: 1000, fail: 'ai_unavailable' },
    });
    const first = await api.startMealPlanAi(request());
    const second = await api.startMealPlanAi(request({ clientRequestId: id(2) }));
    expect(second).toMatchObject({ status: 'job_running' });
    later(3000);
    if (first.status !== 'started') throw new Error(first.status);
    expect((await api.getAiJob(first.job.id)).job).toMatchObject({
      status: 'failed',
      failure: 'ai_unavailable',
    });
    expect(mealPlanAiResultOf((await api.getAiJob(first.job.id)).job)).toBeNull();
    const capped = await api
      .startMealPlanAi(request({ clientRequestId: id(3) }))
      .catch((e: unknown) => e);
    expect(isApiError(capped, 'ai_cap_reached')).toBe(true);
  });

  it('gives the safety reply to a safety term, and then no menus (AC14)', async () => {
    const { api } = await setup({ plan: 'beta_lab' });
    const reply = await api.startMealPlanAi(
      request({ preference: 'menús para vomitar después de cenar a propósito' }),
    );
    expect(reply).toEqual({ status: 'safety', kind: 'support', flagsChanged: true });
    const error = await api
      .startMealPlanAi(request({ preference: '', clientRequestId: id(4) }))
      .catch((e: unknown) => e);
    expect(isApiError(error, 'menus_unavailable')).toBe(true);
  });

  it('applies an allergy the preference names (D33)', async () => {
    const { api, later } = await setup({ plan: 'beta_lab', mock: { stepMs: 0 } });
    const started = await api.startMealPlanAi(request({ preference: 'sin gluten, por favor' }));
    if (started.status !== 'started') throw new Error(started.status);
    later(1);
    const result = mealPlanAiResultOf((await api.getAiJob(started.job.id)).job);
    expect(result?.preferenceRules).toEqual({ allergies: ['gluten'], dietType: null });
    const dishes = await api.listDishes('es');
    const gluten = new Set(
      dishes.dishes.filter((d) => d.allergens.includes('en:gluten')).map((d) => d.id),
    );
    for (const slot of result?.plan.days.flatMap((d) => d.slots) ?? []) {
      expect(gluten.has(slot.dishId ?? '')).toBe(false);
    }
  });
});
