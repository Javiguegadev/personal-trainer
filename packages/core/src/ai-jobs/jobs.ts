import { AI_JOB_LIMITS, type AiJob, type AiJobFailure, type AiJobStatus } from '@pt/contracts';

/**
 * AI jobs (spec 028, ADR 009): the rules the API applies when it reads, cancels, counts and expires a
 * job. The clock is always passed in.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A job as its owner reads it (AC3): one still `running` `staleMs` after it started is failed with
 * `timeout`, finished at that read; `timedOut` tells the API to store it so.
 */
export function jobView<J extends AiJob>(job: J, now: Date): { job: J; timedOut: boolean } {
  const stale =
    job.status === 'running' && now.getTime() - Date.parse(job.startedAt) >= AI_JOB_LIMITS.staleMs;
  if (!stale) return { job, timedOut: false };
  return {
    job: {
      ...job,
      status: 'failed',
      step: null,
      failure: 'timeout',
      finishedAt: now.toISOString(),
    },
    timedOut: true,
  };
}

/** Only a running job can be cancelled (AC5): a finished one answers 409. */
export function canCancelJob(job: { status: AiJobStatus }): boolean {
  return job.status === 'running';
}

/**
 * Whether a job uses one of the day's uses of its kind (Assumptions): every one, cancelled and failed
 * included, but one the budget refused before any model call (AC13).
 */
export function jobCountsForCap(job: { failure: AiJobFailure | null }): boolean {
  return job.failure !== 'budget';
}

/** Jobs created before this are deleted by the daily cron (AC7). */
export function jobsRetentionCutoff(now: Date): Date {
  return new Date(now.getTime() - AI_JOB_LIMITS.retentionDays * DAY_MS);
}

/** The unseen list holds the jobs that finished after this (AC4). */
export function unseenJobsCutoff(now: Date): Date {
  return new Date(now.getTime() - AI_JOB_LIMITS.unseenHours * HOUR_MS);
}
