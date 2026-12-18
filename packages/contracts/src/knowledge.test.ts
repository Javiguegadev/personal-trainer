import { describe, expect, it } from 'vitest';
import { GuidelineSourceIdSchema } from './assistant';
import {
  GetGuidelineInputSchema,
  GuidelineReviewSchema,
  KNOWLEDGE_LIMITS,
  KnowledgeSourceIdSchema,
  KnowledgeTopicSchema,
} from './knowledge';

describe('knowledge base v2 (spec 029)', () => {
  it('keeps every v1 source id and adds the new ones (AC2)', () => {
    const v1 = GuidelineSourceIdSchema.options;
    expect(KnowledgeSourceIdSchema.options.slice(0, v1.length)).toEqual(v1);
    expect(KnowledgeSourceIdSchema.options.length).toBeGreaterThan(v1.length + 10);
  });

  it('has the v1 topics plus the sixteen new ones (AC1)', () => {
    expect(KnowledgeTopicSchema.options).toHaveLength(15 + 16);
    for (const topic of KnowledgeTopicSchema.options) expect(topic).toMatch(/^[a-z]+$/);
  });

  it('takes a query, a topic or ids, at least one (AC9)', () => {
    expect(GetGuidelineInputSchema.safeParse({ query: 'weekly sets per muscle' }).success).toBe(
      true,
    );
    expect(GetGuidelineInputSchema.safeParse({ topic: 'deload' }).success).toBe(true);
    expect(GetGuidelineInputSchema.safeParse({ ids: ['g-volume-01'] }).success).toBe(true);
    expect(GetGuidelineInputSchema.safeParse({}).success).toBe(false);
    expect(GetGuidelineInputSchema.safeParse({ query: null, topic: null, ids: null }).success).toBe(
      false,
    );
  });

  it('bounds the query and the ids', () => {
    expect(GetGuidelineInputSchema.safeParse({ query: 'ab' }).success).toBe(false);
    expect(GetGuidelineInputSchema.safeParse({ query: 'x'.repeat(121) }).success).toBe(false);
    const ids = Array.from({ length: KNOWLEDGE_LIMITS.idsMax + 1 }, (_, i) => `g-volume-0${i}`);
    expect(GetGuidelineInputSchema.safeParse({ ids }).success).toBe(false);
    expect(GetGuidelineInputSchema.safeParse({ ids: ['volume-01'] }).success).toBe(false);
    expect(GetGuidelineInputSchema.safeParse({ topic: 'cardio' }).success).toBe(false);
  });

  it('trims the query and reads null as absent', () => {
    const parsed = GetGuidelineInputSchema.parse({ query: '  deload week ', topic: null });
    expect(parsed.query).toBe('deload week');
    expect(parsed.topic).toBeNull();
  });
});

describe('GuidelineReviewSchema (AC12)', () => {
  it('takes one verdict and a reason per passage', () => {
    const review = {
      verdicts: [{ id: 'g-volume-01', verdict: 'overstated', reason: 'The source says may.' }],
    };
    expect(GuidelineReviewSchema.parse(review)).toEqual(review);
    expect(() =>
      GuidelineReviewSchema.parse({
        verdicts: [{ id: 'g-volume-01', verdict: 'wrong', reason: 'x' }],
      }),
    ).toThrow();
    expect(() =>
      GuidelineReviewSchema.parse({
        verdicts: [{ id: 'g-volume-01', verdict: 'faithful', reason: '' }],
      }),
    ).toThrow();
  });
});
