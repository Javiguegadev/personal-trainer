import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import {
  LEAGUE_FLOORS,
  LEAGUES,
  QuantilesSchema,
  STRENGTH_LIMITS,
  StrengthComparisonRequestSchema,
  StrengthReferenceSchema,
  StrengthStandingResponseSchema,
  type StrengthReference,
  type StrengthStandingResponse,
} from './strength';

const BENCH = '00000000-0000-4000-8000-000000000001';
const INCLINE = '00000000-0000-4000-8000-000000000002';

const reference: StrengthReference = {
  exerciseId: INCLINE,
  sex: 'male',
  ageBand: '18-29',
  quantiles: { '10': 0.64, '50': 0.85, '90': 1.18 },
  anchorExerciseId: BENCH,
  ratio: 0.8,
  approximate: true,
};

const standing: StrengthStandingResponse = {
  status: 'on',
  comparison: { enabled: true, group: null },
  group: 'male',
  overall: { league: 'platinum', percentile: 68, exerciseIds: [BENCH] },
  lifts: [
    {
      exerciseId: BENCH,
      name: 'Press de banca',
      bestE1rmKg: 100,
      bestDate: '2026-12-10',
      bestSet: { weightKg: 85, reps: 5 },
      bodyWeightKg: 80,
      ratio: 1.25,
      percentile: { value: 68, bound: 'exact' },
      approximate: false,
      anchor: null,
      league: 'platinum',
      maxRatio: 2.22,
      cohort: { n: 320, appWeight: 0.39 },
      table: [
        { ratio: 0.8, percentile: 10 },
        { ratio: 1.48, percentile: 90 },
      ],
      reason: null,
      implausibleSet: false,
    },
  ],
  computedAt: '2026-12-14T10:00:00.000+01:00',
};

describe('strength contracts (spec 024)', () => {
  it('orders the six leagues with their floors (Assumptions, AC11)', () => {
    expect(LEAGUES).toEqual(['bronze', 'silver', 'gold', 'platinum', 'diamond', 'elite']);
    const floors = LEAGUES.map((league) => LEAGUE_FLOORS[league]);
    expect(floors).toEqual([0, 20, 40, 60, 80, 95]);
  });

  it('keeps the limits of the assumptions', () => {
    expect(STRENGTH_LIMITS).toMatchObject({
      windowDays: 365,
      bodyWeightWindowDays: 30,
      rankingRepsMin: 1,
      rankingRepsMax: 10,
      minSessions: 2,
      cohortMin: 50,
      fullTableFrom: 1000,
      cohortStep: 5,
      blendConstant: 500,
      plausibilityFactor: 1.5,
      cohortMaxAgeHours: 24,
    });
  });

  it('accepts quantiles at any points, rising, and refuses the rest (AC7)', () => {
    expect(QuantilesSchema.safeParse({ '25': 0.7, '50': 0.9, '75': 1.1 }).success).toBe(true);
    expect(QuantilesSchema.safeParse({ '5': 0.5, '95': 1.5 }).success).toBe(true);
    // Equal ratios at two points are allowed (a flat stretch); a falling one is not.
    expect(QuantilesSchema.safeParse({ '10': 0.7, '20': 0.7 }).success).toBe(true);
    expect(QuantilesSchema.safeParse({ '10': 0.9, '20': 0.7 }).success).toBe(false);
    expect(QuantilesSchema.safeParse({ '50': 0.9 }).success).toBe(false);
    for (const key of ['0', '100', '05', 'p50']) {
      expect(QuantilesSchema.safeParse({ [key]: 0.5, '60': 1 }).success).toBe(false);
    }
  });

  it('bounds a derived lift ratio to 0.05–2.5 (AC7b)', () => {
    expect(StrengthReferenceSchema.parse(reference)).toEqual(reference);
    for (const ratio of [0.04, 2.51]) {
      expect(StrengthReferenceSchema.safeParse({ ...reference, ratio }).success).toBe(false);
    }
    const anchor = { ...reference, exerciseId: BENCH, anchorExerciseId: null, ratio: null };
    expect(StrengthReferenceSchema.safeParse({ ...anchor, approximate: false }).success).toBe(true);
  });

  it('parses a standing with only the user own values and aggregate tables (AC14)', () => {
    expect(StrengthStandingResponseSchema.parse(standing)).toEqual(standing);
    const below = {
      ...standing,
      lifts: [{ ...standing.lifts[0]!, percentile: { value: 5, bound: 'below' } }],
    };
    expect(StrengthStandingResponseSchema.safeParse(below).success).toBe(true);
    const tooMany = {
      ...standing,
      overall: { league: 'gold', percentile: 50, exerciseIds: [BENCH, BENCH, BENCH, BENCH] },
    };
    expect(StrengthStandingResponseSchema.safeParse(tooMany).success).toBe(false);
  });

  it('takes the setting with an optional group (AC13, D5)', () => {
    expect(StrengthComparisonRequestSchema.safeParse({ enabled: false }).success).toBe(true);
    expect(
      StrengthComparisonRequestSchema.safeParse({ enabled: true, group: 'female' }).success,
    ).toBe(true);
    expect(
      StrengthComparisonRequestSchema.safeParse({ enabled: true, group: 'other' }).success,
    ).toBe(false);
  });

  it('raises the consent version: the text names the anonymous aggregate use (AC14)', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v19');
  });
});
