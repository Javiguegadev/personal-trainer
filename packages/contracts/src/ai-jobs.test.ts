import { describe, expect, it } from 'vitest';
import {
  AI_JOB_LIMITS,
  AiJobKindSchema,
  AiJobListQuerySchema,
  AiJobSchema,
  AiJobStartFieldsSchema,
} from './ai-jobs';
import {
  CappedFeatureSchema,
  EntitlementsResponseSchema,
  PREMIUM_LIMITS,
  PlanIdSchema,
  PremiumFeatureSchema,
} from './entitlements';

const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-17T10:00:00.000Z';

describe('AI jobs (spec 028, ADR 009)', () => {
  it('stops its work under the 300 s function limit and reads stale jobs at 300 s', () => {
    expect(AI_JOB_LIMITS.runMs).toBeLessThan(AI_JOB_LIMITS.staleMs);
    expect(AI_JOB_LIMITS.staleMs).toBe(300_000);
    expect(AI_JOB_LIMITS.retentionDays).toBe(30);
  });

  it('has one kind per premium feature but the coach (spec 033) and the insights (spec 035)', () => {
    expect([...AiJobKindSchema.options, 'coach', 'weekly_insights']).toEqual(
      PremiumFeatureSchema.options,
    );
  });

  it('reads a running job and a finished one', () => {
    const running = {
      id,
      kind: 'meal_plan',
      status: 'running',
      step: 'reading',
      failure: null,
      result: null,
      startedAt: at,
      finishedAt: null,
      seenAt: null,
    };
    expect(AiJobSchema.parse(running)).toEqual(running);
    const failed = { ...running, status: 'failed', step: null, failure: 'timeout', finishedAt: at };
    expect(AiJobSchema.parse(failed).failure).toBe('timeout');
    expect(AiJobSchema.safeParse({ ...running, kind: 'assistant' }).success).toBe(false);
  });

  it('needs a client request id to start, and lists only the unseen jobs', () => {
    expect(AiJobStartFieldsSchema.safeParse({}).success).toBe(false);
    expect(AiJobStartFieldsSchema.parse({ clientRequestId: id }).clientRequestId).toBe(id);
    expect(AiJobListQuerySchema.safeParse({ unseen: 'true' }).success).toBe(true);
    expect(AiJobListQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('premium access in the beta (spec 028 AC8–AC10)', () => {
  it('has three beta plans and caps the premium features', () => {
    expect(PlanIdSchema.options).toEqual(['beta', 'beta_premium', 'beta_lab']);
    for (const feature of PremiumFeatureSchema.options) {
      expect(CappedFeatureSchema.options).toContain(feature);
    }
    expect(PREMIUM_LIMITS.perDay.beta_lab).toBeGreaterThan(PREMIUM_LIMITS.perDay.beta_premium);
    expect(PREMIUM_LIMITS.budgetShare).toBe(0.75);
  });

  it('lists every capped feature in the entitlements', () => {
    const features = Object.fromEntries(
      CappedFeatureSchema.options.map((f) => [f, { cap: 1, remaining: 1 }]),
    );
    const body = { plan: 'beta', premium: false, features, mealPlanMode: 'core' };
    expect(EntitlementsResponseSchema.safeParse(body).success).toBe(true);
    const missing = Object.fromEntries(Object.entries(features).filter(([f]) => f !== 'meal_plan'));
    expect(EntitlementsResponseSchema.safeParse({ ...body, features: missing }).success).toBe(
      false,
    );
  });
});
