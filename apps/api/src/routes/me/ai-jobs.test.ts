import { AiUnavailableError } from '@pt/ai';
import {
  AiJobListResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  CONSENT_VERSION,
  CronDailyResponseSchema,
  EntitlementsResponseSchema,
  ExportResponseSchema,
  type AiJobKind,
} from '@pt/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../deps';
import {
  AiJobInvalidOutput,
  startAiJob,
  type AiJobContext,
  type AiJobWork,
} from '../../services/ai-jobs';
import {
  NOW,
  OTHER_USER_ID,
  USER_ID,
  createTestApp,
  labelUsage,
  type TestAppOptions,
} from '../../test/fakes';

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

const EMAIL = 'ana@example.com';
const USER: AuthUser = { userId: USER_ID, email: EMAIL };
const REQUEST_1 = 'c0000000-0000-4000-8000-000000000001';
const REQUEST_2 = 'c0000000-0000-4000-8000-000000000002';
const INPUT = { days: 7, note: 'sin gluten' };
const SNAPSHOT = { kcal: 2100 };
const RESULT = { days: [{ localDate: '2026-11-12' }] };

const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

/** A consented user, on the lab list unless `lab: false`. */
async function setup(options: TestAppOptions & { lab?: boolean } = {}) {
  const t = await createTestApp(options);
  t.store.invites.add(EMAIL);
  if (options.lab !== false) t.store.labInvites.add(EMAIL);
  const res = await t.call('POST', '/me/consent', {
    kind: 'health_data',
    version: CONSENT_VERSION,
  });
  expect(res.status).toBe(204);
  return t;
}

/** Work that waits until the test lets it finish. */
function controlledWork() {
  const calls: AiJobContext[] = [];
  let finish: (result: unknown) => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const work: AiJobWork = (context) => {
    calls.push(context);
    return new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
  };
  return {
    work,
    calls,
    finish: (result: unknown) => finish(result),
    fail: (error: unknown) => fail(error),
  };
}

function start(
  t: TestApp,
  work: AiJobWork,
  over: { kind?: AiJobKind; clientRequestId?: string; user?: AuthUser } = {},
) {
  return startAiJob(
    t.deps,
    over.user ?? USER,
    over.kind ?? 'meal_plan',
    { clientRequestId: over.clientRequestId ?? REQUEST_1, input: INPUT, snapshot: SNAPSHOT },
    work,
  );
}

async function started(t: TestApp, work: AiJobWork, over: Parameters<typeof start>[2] = {}) {
  const result = await start(t, work, over);
  if (result.status !== 'started') throw new Error(`not started: ${result.status}`);
  return result.job;
}

async function readJob(t: TestApp, id: string, token?: string) {
  return t.call('GET', `/me/ai-jobs/${id}`, undefined, token);
}

async function jobOf(t: TestApp, id: string) {
  const res = await readJob(t, id);
  expect(res.status).toBe(200);
  return AiJobStartResponseSchema.parse(await res.json()).job;
}

describe('GET /me/entitlements (spec 028 AC8, AC9, AC10)', () => {
  it('gives a lab account 5 uses a day of each premium feature', async () => {
    const t = await setup();
    const res = await t.call('GET', '/me/entitlements');
    expect(res.status).toBe(200);
    const body = EntitlementsResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ plan: 'beta_lab', premium: true, mealPlanMode: 'ai' });
    expect(body.features.meal_plan).toEqual({ cap: 5, remaining: 5 });
    expect(body.features.workout_program).toEqual({ cap: 5, remaining: 5 });
    expect(body.features.assistant).toEqual({ cap: 20, remaining: 20 });
  });

  it('finds the lab mark whatever the case of the email', async () => {
    const t = await setup();
    const token = await t.tokens.sign({ email: 'Ana@Example.COM' });
    const body = EntitlementsResponseSchema.parse(
      await (await t.call('GET', '/me/entitlements', undefined, token)).json(),
    );
    expect(body.plan).toBe('beta_lab');
  });

  it('gives everyone else the premium plan only with PREMIUM_AI_ACCESS=beta', async () => {
    const lab = await setup({ lab: false });
    const beta = EntitlementsResponseSchema.parse(
      await (await lab.call('GET', '/me/entitlements')).json(),
    );
    expect(beta).toMatchObject({ plan: 'beta', premium: false });
    expect(beta.features.meal_plan).toEqual({ cap: 0, remaining: 0 });

    const open = await setup({ lab: false, premiumAiAccess: 'beta' });
    const premium = EntitlementsResponseSchema.parse(
      await (await open.call('GET', '/me/entitlements')).json(),
    );
    expect(premium).toMatchObject({ plan: 'beta_premium', premium: true });
    expect(premium.features.workout_program).toEqual({ cap: 1, remaining: 1 });
  });

  it('turns the premium AI off for everyone, lab included', async () => {
    const t = await setup({ premiumAiAccess: 'off' });
    const body = EntitlementsResponseSchema.parse(
      await (await t.call('GET', '/me/entitlements')).json(),
    );
    expect(body.plan).toBe('beta');
  });

  it("counts what is left today: a standard feature's calls, a premium feature's jobs", async () => {
    const t = await setup();
    t.store.rows(USER_ID).aiUsage.push({ ...labelUsage(), createdAt: NOW.toISOString() });
    const job = controlledWork();
    await started(t, job.work);
    const body = EntitlementsResponseSchema.parse(
      await (await t.call('GET', '/me/entitlements')).json(),
    );
    expect(body.features.label_scan.remaining).toBe(body.features.label_scan.cap - 1);
    expect(body.features.meal_plan).toEqual({ cap: 5, remaining: 4 });
    job.finish(RESULT);
    await t.settle();
  });

  it('needs a token (401) and, with the invite list on, an invite (403)', async () => {
    const t = await setup({ betaInviteOnly: true });
    expect((await t.call('GET', '/me/entitlements', undefined, null)).status).toBe(401);
    const stranger = await t.tokens.sign({ sub: OTHER_USER_ID, email: 'bo@example.com' });
    const res = await t.call('GET', '/me/entitlements', undefined, stranger);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('not_invited');
  });
});

describe('starting a job (spec 028 AC1, AC2, AC9)', () => {
  it('stores the job, answers at once and runs the work after the response', async () => {
    const t = await setup();
    const job = controlledWork();
    const result = await start(t, job.work);
    expect(result).toMatchObject({
      status: 'started',
      job: { kind: 'meal_plan', status: 'running', step: 'reading', result: null },
    });
    const stored = t.store.aiJobs.jobs[0];
    expect(stored).toMatchObject({ userId: USER_ID, input: INPUT, snapshot: SNAPSHOT });
    expect(job.calls).toHaveLength(1);

    await job.calls[0]!.setStep('choosing');
    const id = t.store.aiJobs.jobs[0]!.id;
    expect(await jobOf(t, id)).toMatchObject({ status: 'running', step: 'choosing' });

    job.finish(RESULT);
    await t.settle();
    expect(await jobOf(t, id)).toMatchObject({
      status: 'succeeded',
      step: null,
      result: RESULT,
      failure: null,
      finishedAt: NOW.toISOString(),
    });
  });

  it('returns the same job to a retry and never starts a second one', async () => {
    const t = await setup();
    const job = controlledWork();
    const first = await started(t, job.work);
    const retry = await start(t, job.work);
    expect(retry).toEqual({ status: 'started', job: first });
    expect(job.calls).toHaveLength(1);
    expect(t.store.aiJobs.jobs).toHaveLength(1);
    job.finish(RESULT);
    await t.settle();
  });

  it('answers job_running with the running job to another start of the same kind', async () => {
    const t = await setup();
    const job = controlledWork();
    const first = await started(t, job.work);
    const second = await start(t, job.work, { clientRequestId: REQUEST_2 });
    expect(second).toEqual({ status: 'job_running', job: first });
    // Another kind runs at the same time.
    const program = controlledWork();
    const other = await start(t, program.work, {
      clientRequestId: REQUEST_2,
      kind: 'workout_program',
    });
    expect(other.status).toBe('started');
    job.finish(RESULT);
    program.finish(RESULT);
    await t.settle();
  });

  it('refuses a plan without the feature before anything else (not_entitled)', async () => {
    const t = await setup({ lab: false });
    const job = controlledWork();
    expect(await start(t, job.work)).toEqual({ status: 'not_entitled' });
    expect(t.store.aiJobs.jobs).toEqual([]);
    expect(job.calls).toEqual([]);
  });

  it('stops at the day cap (cap_reached), and counts a new day again', async () => {
    const t = await setup({ lab: false, premiumAiAccess: 'beta' });
    const work: AiJobWork = async () => RESULT;
    await started(t, work);
    await t.settle();
    expect(await start(t, work, { clientRequestId: REQUEST_2 })).toEqual({ status: 'cap_reached' });
    t.clock.now = at(24 * 3600);
    expect((await start(t, work, { clientRequestId: REQUEST_2 })).status).toBe('started');
    await t.settle();
  });
});

describe('reading a job (spec 028 AC3, AC4)', () => {
  it("gives another user's job as 404, and needs a token and the consent", async () => {
    const t = await setup();
    const id = (await started(t, async () => RESULT)).id;
    await t.settle();
    const other = await t.tokens.sign({ sub: OTHER_USER_ID, email: 'bo@example.com' });
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION }, other);
    const res = await readJob(t, id, other);
    expect(res.status).toBe(404);
    expect((await errorOf(res)).code).toBe('not_found');
    expect((await t.call('GET', `/me/ai-jobs/${id}`, undefined, null)).status).toBe(401);

    const noConsent = await t.tokens.sign({ sub: 'd0000000-0000-4000-8000-000000000009' });
    expect((await readJob(t, id, noConsent)).status).toBe(403);
  });

  it('stores a job still running 300 s after it started as failed with timeout', async () => {
    const t = await setup();
    const job = controlledWork();
    const { id } = await started(t, job.work);
    t.clock.now = at(299);
    expect((await jobOf(t, id)).status).toBe('running');
    t.clock.now = at(300);
    expect(await jobOf(t, id)).toMatchObject({
      status: 'failed',
      failure: 'timeout',
      finishedAt: at(300).toISOString(),
    });
    // The work ends later: its result is discarded.
    job.finish(RESULT);
    await t.settle();
    expect(await jobOf(t, id)).toMatchObject({ status: 'failed', result: null });
  });

  it('lists the finished jobs of the last 24 h not yet seen, and marks one seen', async () => {
    const t = await setup();
    const old = await started(t, async () => RESULT);
    await t.settle();
    t.clock.now = at(25 * 3600);
    const recent = await started(t, async () => RESULT, { clientRequestId: REQUEST_2 });
    await t.settle();
    const running = controlledWork();
    await started(t, running.work, {
      kind: 'workout_program',
      clientRequestId: 'c0000000-0000-4000-8000-000000000003',
    });

    const list = async () => {
      const res = await t.call('GET', '/me/ai-jobs?unseen=true');
      expect(res.status).toBe(200);
      return AiJobListResponseSchema.parse(await res.json()).jobs.map((j) => j.id);
    };
    expect(await list()).toEqual([recent.id]);
    expect(old.id).not.toBe(recent.id);

    const seen = await t.call('POST', `/me/ai-jobs/${recent.id}/seen`);
    expect(seen.status).toBe(204);
    expect(await list()).toEqual([]);

    const unknown = 'c0000000-0000-4000-8000-0000000000ff';
    expect((await t.call('POST', `/me/ai-jobs/${unknown}/seen`)).status).toBe(404);
    expect((await t.call('GET', '/me/ai-jobs')).status).toBe(400);
    expect((await t.call('GET', '/me/ai-jobs?unseen=true', undefined, null)).status).toBe(401);
    running.finish(RESULT);
    await t.settle();
  });
});

describe('cancelling a job (spec 028 AC5)', () => {
  it('cancels a running job, discards its later result and still counts it', async () => {
    const t = await setup();
    const job = controlledWork();
    const { id } = await started(t, job.work);
    const res = await t.call('POST', `/me/ai-jobs/${id}/cancel`);
    expect(res.status).toBe(200);
    expect(AiJobStartResponseSchema.parse(await res.json()).job).toMatchObject({
      status: 'cancelled',
      finishedAt: NOW.toISOString(),
    });
    job.finish(RESULT);
    await t.settle();
    expect(await jobOf(t, id)).toMatchObject({ status: 'cancelled', result: null });

    const body = EntitlementsResponseSchema.parse(
      await (await t.call('GET', '/me/entitlements')).json(),
    );
    expect(body.features.meal_plan.remaining).toBe(4);
  });

  it('answers 409 job_finished for a finished job and 404 for an unknown one', async () => {
    const t = await setup();
    const { id } = await started(t, async () => RESULT);
    await t.settle();
    const res = await t.call('POST', `/me/ai-jobs/${id}/cancel`);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('job_finished');
    const unknown = 'c0000000-0000-4000-8000-0000000000ff';
    expect((await t.call('POST', `/me/ai-jobs/${unknown}/cancel`)).status).toBe(404);
    expect((await t.call('POST', `/me/ai-jobs/${id}/cancel`, undefined, null)).status).toBe(401);
  });
});

describe('how a job fails (spec 028 AC6)', () => {
  it('records every model call with the job id, the failed one too', async () => {
    const t = await setup();
    const usage = { ...labelUsage(), costUsd: 0.01 };
    const { id } = await started(t, async (context) => {
      await context.recordCall(usage);
      throw new AiUnavailableError('error', { ...usage, status: 'error' }, 'The model failed');
    });
    await t.settle();
    expect(await jobOf(t, id)).toMatchObject({ status: 'failed', failure: 'ai_unavailable' });
    expect(t.store.rows(USER_ID).aiUsage.map((u) => [u.status, u.jobId])).toEqual([
      ['ok', id],
      ['error', id],
    ]);
  });

  it('fails with invalid_output when the checks refuse the output', async () => {
    const t = await setup();
    const { id } = await started(t, async () => {
      throw new AiJobInvalidOutput();
    });
    await t.settle();
    expect((await jobOf(t, id)).failure).toBe('invalid_output');
  });

  it('fails with error on anything else, and Sentry gets the job id and kind only', async () => {
    const t = await setup();
    const { id } = await started(t, async () => {
      throw new Error('boom');
    });
    await t.settle();
    expect((await jobOf(t, id)).failure).toBe('error');
    expect(t.monitor.exceptions).toHaveLength(1);
    const context = t.monitor.exceptions[0]!.context;
    expect(context).toEqual({
      route: 'job:meal_plan',
      method: 'JOB',
      requestId: id,
      userId: USER_ID,
    });
    expect(JSON.stringify(context)).not.toContain('gluten');
  });

  describe('the time limit', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('stops the work after 240 s with timeout and aborts its signal', async () => {
      const t = await setup();
      const job = controlledWork();
      const { id } = await started(t, job.work);
      await vi.advanceTimersByTimeAsync(240_000);
      await t.settle();
      expect(job.calls[0]!.signal.aborted).toBe(true);
      expect((await jobOf(t, id)).failure).toBe('timeout');
    });
  });
});

describe('the premium share of the budget (spec 028 AC13)', () => {
  it('fails a job with budget at 75 %: no model call, no usage row, no use of the cap', async () => {
    const t = await setup({ aiDailyBudgetUsd: 2 });
    t.store.orphanAiUsage.push({ ...labelUsage(), costUsd: 1.5, createdAt: NOW.toISOString() });
    const job = controlledWork();
    const { id } = await started(t, job.work);
    await t.settle();
    expect(job.calls).toEqual([]);
    expect(await jobOf(t, id)).toMatchObject({ status: 'failed', failure: 'budget' });
    expect(t.store.rows(USER_ID).aiUsage).toEqual([]);
    const body = EntitlementsResponseSchema.parse(
      await (await t.call('GET', '/me/entitlements')).json(),
    );
    expect(body.features.meal_plan.remaining).toBe(5);
  });

  it('runs a job below 75 %', async () => {
    const t = await setup({ aiDailyBudgetUsd: 2 });
    t.store.orphanAiUsage.push({ ...labelUsage(), costUsd: 1.49, createdAt: NOW.toISOString() });
    const { id } = await started(t, async () => RESULT);
    await t.settle();
    expect((await jobOf(t, id)).status).toBe('succeeded');
  });
});

describe('GET /internal/cron/daily (spec 028 AC7)', () => {
  const cron = (t: TestApp, bearer: string | null) =>
    t.call('GET', '/internal/cron/daily', undefined, bearer);

  it('deletes the jobs created more than 30 days ago', async () => {
    const t = await setup({ cronSecret: 'cron-secret' });
    await started(t, async () => RESULT);
    await t.settle();
    t.clock.now = at(20 * 86400);
    await started(t, async () => RESULT, { clientRequestId: REQUEST_2 });
    await t.settle();
    t.clock.now = at(30 * 86400 + 1);
    const res = await cron(t, 'cron-secret');
    expect(res.status).toBe(200);
    expect(CronDailyResponseSchema.parse(await res.json())).toEqual({
      deletedJobs: 1,
      deletedMemories: 0,
      deletedDevices: 0,
      deletedPhotos: 0,
      deletedPhotoFiles: 0,
    });
    expect(t.store.aiJobs.jobs).toHaveLength(1);
  });

  it('answers 401 without the secret, with a wrong one, or when it is unset', async () => {
    const t = await setup({ cronSecret: 'cron-secret' });
    expect((await cron(t, null)).status).toBe(401);
    expect((await cron(t, 'wrong')).status).toBe(401);
    // A user's token is not the secret.
    expect((await cron(t, t.token)).status).toBe(401);
    const unset = await setup();
    expect((await cron(unset, 'cron-secret')).status).toBe(401);
  });
});

describe('privacy (spec 028 AC18)', () => {
  it('exports the jobs with their input and deletes them with the account', async () => {
    const t = await setup();
    const usage = { ...labelUsage(), costUsd: 0.01 };
    const { id } = await started(t, async (context) => {
      await context.recordCall(usage);
      return RESULT;
    });
    await t.settle();
    const exported = ExportResponseSchema.parse(await (await t.call('GET', '/me/export')).json());
    expect(exported.aiJobs).toEqual([
      expect.objectContaining({
        id,
        kind: 'meal_plan',
        input: INPUT,
        snapshot: SNAPSHOT,
        result: RESULT,
      }),
    ]);

    expect((await t.call('DELETE', '/me')).status).toBe(204);
    expect(t.store.aiJobs.jobs).toEqual([]);
    expect(t.store.orphanAiUsage).toEqual([expect.objectContaining({ costUsd: 0.01 })]);
    expect(t.store.orphanAiUsage[0]).not.toHaveProperty('jobId');
  });
});
