import { randomUUID } from 'node:crypto';
import { AiUnavailableError } from '@pt/ai';
import {
  AI_JOB_LIMITS,
  type AiJob,
  type AiJobFailure,
  type AiJobKind,
  type AiJobStep,
} from '@pt/contracts';
import { canCancelJob, jobsRetentionCutoff, jobView, unseenJobsCutoff } from '@pt/core';
import type { AiJobOutcome, AiUsageRecord, AuthUser, Deps } from '../deps';
import { AiBudgetRefusal, budgetAllows, recordAiCall, recordAiFailure } from './ai-budget';
import { planOf, premiumCap } from './entitlements';
import { pushNotice } from './push';

/**
 * AI jobs (spec 028, ADR 009): a premium feature's route stores the job, answers 202 at once and runs
 * the work after the response with `deps.background`; the app polls `GET /me/ai-jobs/{id}`.
 */

type JobDeps = Pick<
  Deps,
  'store' | 'now' | 'premiumAiAccess' | 'aiDailyBudgetUsd' | 'monitor' | 'background' | 'push'
>;

/**
 * The jobs somebody asks for and leaves running (spec 034 AC11). A failed one sends nothing: its text says
 * that what they asked for is ready.
 */
const NOTIFIED_JOBS: ReadonlySet<AiJobKind> = new Set(['meal_plan', 'workout_program']);

/** What the work of a job gets: its id, a signal and the calls that report its progress. */
export interface AiJobContext {
  jobId: string;
  /** Aborted when the job's time is up (`AI_JOB_LIMITS.runMs`): pass it to the model calls. */
  signal: AbortSignal;
  /** The step the app shows (spec 019's wait in steps). */
  setStep(step: AiJobStep): Promise<void>;
  /**
   * Records a model call that answered, with the job id (AC6). A call that failed is recorded by the
   * runner from the `AiUnavailableError` the work throws.
   */
  recordCall(usage: AiUsageRecord): Promise<void>;
}

/**
 * The work of a job: returns the result, already validated by the kind's schema and by `@pt/core`.
 * Throws `AiJobInvalidOutput` when they refuse it, `AiUnavailableError` when the model fails.
 */
export type AiJobWork = (context: AiJobContext) => Promise<unknown>;

/** The model's output failed the kind's schema or the rules of `@pt/core` (AC6). */
export class AiJobInvalidOutput extends Error {
  constructor(message = 'The job output failed its checks') {
    super(message);
    this.name = 'AiJobInvalidOutput';
  }
}

class AiJobTimeout extends Error {
  constructor() {
    super(`The job ran past ${AI_JOB_LIMITS.runMs} ms`);
    this.name = 'AiJobTimeout';
  }
}

export type StartAiJobResult =
  /** 202 with the new job, or with the job of a retry (AC1, AC2). */
  | { status: 'started'; job: AiJob }
  /** 403 `not_entitled`: the plan has no use of the kind (AC9). */
  | { status: 'not_entitled' }
  /** 409 `job_running` with the running job of the kind (AC2). */
  | { status: 'job_running'; job: AiJob }
  /** 429 `ai_cap_reached` (AC9, D2). */
  | { status: 'cap_reached' };

/** A job as its owner reads it: one past `staleMs` is stored as failed with `timeout` (AC3). */
async function readJob(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  job: AiJob,
): Promise<AiJob> {
  const now = deps.now();
  const read = jobView(job, now);
  if (!read.timedOut) return job;
  const stored = await deps.store.finishAiJob(
    userId,
    job.id,
    { status: 'failed', failure: 'timeout' },
    now,
  );
  if (stored) return read.job;
  // The work ended at the same moment: what it stored wins.
  return (await deps.store.getAiJob(userId, job.id)) ?? read.job;
}

/** The running job of a kind, once a stale one is stored as failed. */
async function runningJob(deps: Pick<Deps, 'store' | 'now'>, userId: string, kind: AiJobKind) {
  const job = await deps.store.findRunningAiJob(userId, kind);
  if (!job) return null;
  const read = await readJob(deps, userId, job);
  return read.status === 'running' ? read : null;
}

/**
 * Starts a job of a premium feature (AC1, AC2, AC9): 403 before anything else when the plan has no use
 * of it; a retry with the same `clientRequestId` gets the same job; another start while one runs gets
 * the running one; the cap counts the day's jobs. The work runs after the response.
 */
export async function startAiJob(
  deps: JobDeps,
  user: AuthUser,
  kind: AiJobKind,
  request: { clientRequestId: string; input: unknown; snapshot: unknown },
  work: AiJobWork,
): Promise<StartAiJobResult> {
  const { userId } = user;
  const plan = await planOf(deps, user);
  const cap = await premiumCap(deps, userId, plan, kind);
  if (cap.cap === 0) return { status: 'not_entitled' };

  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = await deps.store.findAiJobByRequest(userId, request.clientRequestId);
    if (retry) return { status: 'started', job: await readJob(deps, userId, retry) };
    const running = await runningJob(deps, userId, kind);
    if (running) return { status: 'job_running', job: running };
    if (attempt === 0 && !cap.allowed) return { status: 'cap_reached' };

    const id = randomUUID();
    const startedAt = deps.now();
    const inserted = await deps.store.insertAiJob(userId, {
      id,
      kind,
      clientRequestId: request.clientRequestId,
      input: request.input,
      snapshot: request.snapshot,
      startedAt,
    });
    // Two starts at once: read again (the other one's job, or its running job).
    if (inserted === 'conflict') continue;

    deps.background(runAiJob(deps, userId, id, kind, work));
    return {
      status: 'started',
      job: {
        id,
        kind,
        status: 'running',
        step: 'reading',
        failure: null,
        result: null,
        startedAt: startedAt.toISOString(),
        finishedAt: null,
        seenAt: null,
      },
    };
  }
  throw new Error('An AI job could not be stored');
}

function failureOf(error: unknown): AiJobFailure {
  if (error instanceof AiBudgetRefusal) return 'budget';
  if (error instanceof AiJobTimeout) return 'timeout';
  if (error instanceof AiJobInvalidOutput) return 'invalid_output';
  if (error instanceof AiUnavailableError) {
    return error.status === 'invalid_output' ? 'invalid_output' : 'ai_unavailable';
  }
  return 'error';
}

/**
 * The work of a job after the response (AC1, AC5, AC6, AC13): the premium share of the budget is asked
 * first; the work stops itself after `runMs`; the outcome is stored only while the job still runs, so a
 * cancelled job discards its result. Never rejects: `waitUntil` must not see an error.
 */
async function runAiJob(
  deps: JobDeps,
  userId: string,
  jobId: string,
  kind: AiJobKind,
  work: AiJobWork,
): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new AiJobTimeout();
      controller.abort(error);
      reject(error);
    }, AI_JOB_LIMITS.runMs);
  });
  const context: AiJobContext = {
    jobId,
    signal: controller.signal,
    setStep: (step) => deps.store.setAiJobStep(userId, jobId, step),
    recordCall: (usage) => recordAiCall(deps, userId, usage, jobId),
  };

  let outcome: AiJobOutcome;
  try {
    // AC13: past the premium share, the job fails before any model call and uses no cap.
    if (await budgetAllows(deps, 'premium')) {
      const result = await Promise.race([work(context), timeout]);
      outcome = { status: 'succeeded', result };
    } else {
      outcome = { status: 'failed', failure: 'budget' };
    }
  } catch (error) {
    const failure = failureOf(error);
    outcome = { status: 'failed', failure };
    try {
      if (error instanceof AiUnavailableError) await recordAiFailure(deps, userId, error, jobId);
    } catch (recordError) {
      report(deps, recordError, userId, jobId, kind);
    }
    // Sentry gets the job id and kind, never its input, snapshot or result (AC6).
    if (failure === 'error') report(deps, error, userId, jobId, kind);
  } finally {
    clearTimeout(timer);
  }

  try {
    const stored = await deps.store.finishAiJob(userId, jobId, outcome, deps.now());
    if (stored && outcome.status === 'succeeded' && NOTIFIED_JOBS.has(kind)) {
      await pushNotice(deps, userId, { kind: 'ready', id: jobId });
    }
  } catch (error) {
    report(deps, error, userId, jobId, kind);
  }
  await deps.monitor.flush();
}

function report(
  deps: Pick<Deps, 'monitor'>,
  error: unknown,
  userId: string,
  jobId: string,
  kind: AiJobKind,
) {
  deps.monitor.exception(error, {
    route: `job:${kind}`,
    method: 'JOB',
    requestId: jobId,
    userId,
  });
}

/** `GET /me/ai-jobs/{id}` (AC3): the owner's job, a stale one failed with `timeout`; else null (404). */
export async function getAiJob(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  id: string,
): Promise<AiJob | null> {
  const job = await deps.store.getAiJob(userId, id);
  return job ? readJob(deps, userId, job) : null;
}

/** `GET /me/ai-jobs?unseen=true` (AC4): finished in the last 24 h and not seen, newest first. */
export async function listUnseenAiJobs(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
): Promise<AiJob[]> {
  const since = unseenJobsCutoff(deps.now());
  const jobs = await deps.store.listUnseenAiJobs(userId, since);
  const read = await Promise.all(jobs.map((job) => readJob(deps, userId, job)));
  return read.filter(
    (job) =>
      job.status !== 'running' && job.finishedAt !== null && job.finishedAt >= since.toISOString(),
  );
}

/** `POST /me/ai-jobs/{id}/cancel` (AC5): a running job becomes `cancelled`; a finished one is 409. */
export async function cancelAiJob(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  id: string,
): Promise<{ job: AiJob } | 'not_found' | 'job_finished'> {
  const job = await getAiJob(deps, userId, id);
  if (!job) return 'not_found';
  if (!canCancelJob(job)) return 'job_finished';
  const cancelled = await deps.store.finishAiJob(userId, id, { status: 'cancelled' }, deps.now());
  if (!cancelled) return 'job_finished';
  const stored = await deps.store.getAiJob(userId, id);
  return stored ? { job: stored } : 'not_found';
}

/** The daily cron (AC7): deletes the jobs older than `retentionDays`. */
export async function deleteExpiredAiJobs(deps: Pick<Deps, 'store' | 'now'>): Promise<number> {
  return deps.store.deleteAiJobsBefore(jobsRetentionCutoff(deps.now()));
}
