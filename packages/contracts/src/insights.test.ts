import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import {
  CappedFeatureSchema,
  PREMIUM_LIMITS,
  PremiumFeatureSchema,
  PremiumJobFeatureSchema,
} from './entitlements';
import {
  COINCIDENCE_KINDS,
  INSIGHT_AREAS,
  INSIGHT_RULES,
  InsightKindSchema,
  InsightPatternSchema,
  InsightsAiSliceSchema,
  InsightTextsSchema,
  WeeklyInsightsSchema,
} from './insights';

const common = { passages: [], limits: [] };
const patterns = [
  { kind: 'sleep_change', ...common, averageMinutes: 380, beforeMinutes: 425 },
  { kind: 'sleep_short', ...common, averageMinutes: 380, weeks: 3, ofWeeks: 5 },
  {
    kind: 'sleep_effort',
    ...common,
    rpeShort: 8.1,
    rpeRest: 6.8,
    sessionsShort: 4,
    sessionsRest: 9,
  },
  {
    kind: 'stress_sleep',
    ...common,
    highMinutes: 370,
    restMinutes: 420,
    highDays: 6,
    restDays: 30,
  },
  { kind: 'stress_weekday', ...common, weekday: 1, highDays: 5, answeredDays: 6 },
  {
    kind: 'plan_weekday',
    ...common,
    weekday: 4,
    done: 2,
    planned: 5,
    restDone: 14,
    restPlanned: 16,
  },
  { kind: 'training_change', ...common, trainedMinutes: 240, beforeMinutes: 160 },
  { kind: 'activity_level', ...common, averageMinutes: 170 },
  { kind: 'protein_gap', ...common, averageG: 95, targetG: 130, weeks: 3 },
  { kind: 'protein_weekend', ...common, weekendG: 90, otherG: 120 },
  { kind: 'fiber_gap', ...common, averageG: 16, targetG: 28, weeks: 4 },
];

const insights = {
  weekStart: '2026-12-14',
  patterns: patterns.slice(0, 1),
  missing: ['food'],
  rulesVersion: INSIGHT_RULES.version,
  texts: null,
  createdAt: '2026-12-21T09:00:00.000Z',
};

describe('InsightPatternSchema (spec 035 AC2)', () => {
  it('takes each kind with its own numbers', () => {
    expect(patterns.map((p) => p.kind)).toEqual(InsightKindSchema.options);
    for (const pattern of patterns) expect(InsightPatternSchema.parse(pattern)).toEqual(pattern);
    expect(InsightPatternSchema.safeParse({ kind: 'sleep_change', ...common }).success).toBe(false);
  });

  it('gives every kind an area, and marks the coincidences', () => {
    expect(Object.keys(INSIGHT_AREAS)).toEqual(InsightKindSchema.options);
    expect(COINCIDENCE_KINDS).toEqual(['sleep_effort', 'stress_sleep']);
  });

  it('has no pattern about calories, weight or missing logs', () => {
    const fields = patterns.flatMap((p) => [p.kind, ...Object.keys(p)]);
    expect(fields.filter((f) => /kcal|calor|weightKg|bodyWeight|logged/i.test(f))).toEqual([]);
  });
});

describe('WeeklyInsightsSchema (AC1, AC3)', () => {
  it('holds up to three facts', () => {
    expect(WeeklyInsightsSchema.parse(insights)).toEqual(insights);
    expect(
      WeeklyInsightsSchema.safeParse({ ...insights, patterns: patterns.slice(0, 4) }).success,
    ).toBe(false);
  });

  it('keeps a text that failed its checks as null (AC9)', () => {
    const texts = {
      locale: 'es',
      opening: null,
      facts: [{ kind: 'sleep_change', text: null, idea: null, cited: [] }],
    };
    expect(InsightTextsSchema.parse(texts)).toEqual(texts);
  });
});

describe('InsightsAiSliceSchema (AC16)', () => {
  it('names only the data of the consent', () => {
    expect(Object.keys(InsightsAiSliceSchema.shape)).toEqual([
      'locale',
      'ageBand',
      'goal',
      'focus',
      'facts',
    ]);
    expect(Object.keys(InsightsAiSliceSchema.shape.facts.element.shape)).toEqual([
      'ref',
      'kind',
      'fact',
      'coincidence',
      'ideaAllowed',
      'passages',
    ]);
  });
});

describe('the plan and the consent (AC7, AC16)', () => {
  it('is a premium feature that is not a job', () => {
    expect(PremiumFeatureSchema.options).toContain('weekly_insights');
    expect(CappedFeatureSchema.options).toContain('weekly_insights');
    expect(PremiumJobFeatureSchema.options).not.toContain('weekly_insights');
    expect(PREMIUM_LIMITS.insightsPerDay).toEqual({ beta_premium: 3, beta_lab: 10 });
  });

  it('raises the consent version', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v23');
  });
});
