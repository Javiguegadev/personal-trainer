/**
 * The mock's entitlements and AI jobs (spec 028), with the API's rules: the plan comes from a storage
 * key an E2E sets (the lab mark and `PREMIUM_AI_ACCESS` of the real API), the premium caps count the
 * day's jobs, a job still running 300 s after it started reads as failed with `timeout`.
 */
import {
  CappedFeatureSchema,
  PlanIdSchema,
  type AiJob,
  type AiJobFailure,
  type CappedFeature,
  type EntitlementsResponse,
  type ExportedAiJob,
  type FeatureAllowance,
  type PlanId,
} from '@pt/contracts';
import {
  MEAL_PLAN_MODES,
  canCancelJob,
  canUse,
  isPremiumJobFeature,
  isPremiumPlan,
  jobCountsForCap,
  jobView,
  unseenJobsCutoff,
} from '@pt/core';
import { advanceMockMealPlanJob } from './meal-plan-ai';

/**
 * Storage key of the mock's plan, `{ "plan": "beta_lab" }` (spec 028 AC8): what the lab mark and
 * `PREMIUM_AI_ACCESS` give the account on the real API. `beta` when unset.
 */
export const MOCK_PLAN_KEY = 'pt.mock-plan.v1';

/** What a mock job ends with, kept with it until its steps have passed (spec 025 part c). */
export type MockAiJobOutcome = { result: unknown } | { failure: AiJobFailure };

/**
 * A stored job: what the API keeps besides what the app reads; a job the mock runs by the clock also
 * keeps its outcome and the length of its steps.
 */
export type MockAiJob = ExportedAiJob & {
  clientRequestId: string;
  outcome?: MockAiJobOutcome;
  stepMs?: number;
};

/** What the mock counts of a user: the day's AI calls and jobs. */
export interface MockAiRecord {
  aiUsage: { feature: string; createdAt: string }[];
  aiJobs: MockAiJob[];
}

export function readMockPlan(raw: string | null | undefined): PlanId {
  try {
    if (!raw) return 'beta';
    const parsed = PlanIdSchema.safeParse((JSON.parse(raw) as { plan?: unknown }).plan);
    return parsed.success ? parsed.data : 'beta';
  } catch {
    return 'beta';
  }
}

const utcDay = (at: Date | string) => new Date(at).toISOString().slice(0, 10);

/** `GET /me/entitlements` (AC10): each capped feature's cap and what is left of the UTC day. */
export function mockEntitlements(
  plan: PlanId,
  record: MockAiRecord,
  now: Date,
): EntitlementsResponse {
  const today = utcDay(now);
  const used = (feature: CappedFeature) =>
    isPremiumJobFeature(feature)
      ? record.aiJobs.filter(
          (j) => j.kind === feature && utcDay(j.createdAt) === today && jobCountsForCap(j),
        ).length
      : record.aiUsage.filter((u) => u.feature === feature && utcDay(u.createdAt) === today).length;
  const features = Object.fromEntries(
    CappedFeatureSchema.options.map((feature): [CappedFeature, FeatureAllowance] => {
      const { cap, remaining } = canUse(plan, feature, used(feature));
      return [feature, { cap, remaining }];
    }),
  ) as Record<CappedFeature, FeatureAllowance>;
  return { plan, premium: isPremiumPlan(plan), features, mealPlanMode: MEAL_PLAN_MODES[plan] };
}

const toJob = ({
  clientRequestId: _r,
  input: _i,
  snapshot: _s,
  createdAt: _c,
  outcome: _o,
  stepMs: _m,
  ...job
}: MockAiJob): AiJob => job;

/** A job as its owner reads it: one past 300 s is stored as failed with `timeout` (AC3). */
export function readMockJob(stored: MockAiJob, now: Date): AiJob {
  // A job the mock runs by the clock moves on as it is read (spec 025 part c).
  advanceMockMealPlanJob(stored, now);
  const { job, timedOut } = jobView(toJob(stored), now);
  if (timedOut) Object.assign(stored, job);
  return job;
}

/** `GET /me/ai-jobs?unseen=true` (AC4): finished in the last 24 h and not seen, newest first. */
export function unseenMockJobs(record: MockAiRecord, now: Date): AiJob[] {
  const since = unseenJobsCutoff(now).toISOString();
  return record.aiJobs
    .filter((j) => j.seenAt === null)
    .map((j) => readMockJob(j, now))
    .filter((j) => j.status !== 'running' && j.finishedAt !== null && j.finishedAt >= since)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** `POST /me/ai-jobs/{id}/cancel` (AC5). */
export function cancelMockJob(stored: MockAiJob, now: Date): { job: AiJob } | 'job_finished' {
  const job = readMockJob(stored, now);
  if (!canCancelJob(job)) return 'job_finished';
  Object.assign(stored, { status: 'cancelled', step: null, finishedAt: now.toISOString() });
  return { job: toJob(stored) };
}

/** The export of the jobs (AC18), oldest first. */
export function exportMockJobs(record: MockAiRecord): ExportedAiJob[] {
  return [...record.aiJobs]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ clientRequestId: _r, outcome: _o, stepMs: _m, ...job }) => job);
}
