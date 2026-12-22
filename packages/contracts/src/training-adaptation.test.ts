import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import { CappedFeatureSchema, PREMIUM_LIMITS, PremiumFeatureSchema } from './entitlements';
import { ApiErrorCodeSchema } from './errors';
import { ProgramUpsertRequestSchema } from './training';
import {
  ADAPTATION_RULES,
  AdaptationChangeSchema,
  AdaptationDecisionRequestSchema,
  TrainingAdaptationAiSliceSchema,
  TrainingAdaptationSchema,
} from './training-adaptation';

const id = '00000000-0000-4000-8000-000000000001';

describe('AdaptationChangeSchema (spec 031 AC2)', () => {
  it('takes each kind with its own fields', () => {
    const common = { id, label: 'Press de banca', sessions: 2 };
    const valid = [
      {
        kind: 'raise_weight',
        ...common,
        range: { min: 8, max: 12 },
        fromKg: 60,
        toKg: 62.5,
        reps: 8,
      },
      {
        kind: 'lower_weight',
        ...common,
        range: { min: 8, max: 12 },
        fromKg: 60,
        toKg: 57.5,
        reps: 8,
      },
      { kind: 'raise_reps', ...common, from: { min: 8, max: 12 }, to: { min: 10, max: 14 } },
      { kind: 'raise_time', ...common, fromS: 30, toS: 40 },
      { kind: 'swap', ...common, candidates: [], to: null },
      { kind: 'deload', id: 'deload' },
    ];
    for (const change of valid) expect(AdaptationChangeSchema.parse(change)).toEqual(change);
    expect(AdaptationChangeSchema.safeParse({ kind: 'deload', id }).success).toBe(false);
    expect(
      AdaptationChangeSchema.safeParse({
        kind: 'raise_weight',
        ...common,
        range: { min: 8, max: 12 },
        fromKg: 60,
        toKg: 501,
        reps: 8,
      }).success,
    ).toBe(false);
  });
});

describe('AdaptationDecisionRequestSchema (AC10)', () => {
  const accept = { decision: 'accept', changeIds: [id], today: '2026-12-28', locale: 'es' };

  it('needs at least one ticked change, each once', () => {
    expect(AdaptationDecisionRequestSchema.safeParse(accept).success).toBe(true);
    for (const changeIds of [[], [id, id]]) {
      expect(AdaptationDecisionRequestSchema.safeParse({ ...accept, changeIds }).success).toBe(
        false,
      );
    }
  });

  it('rejects without changes', () => {
    expect(
      AdaptationDecisionRequestSchema.parse({ decision: 'reject', today: '2026-12-28' }).decision,
    ).toBe('reject');
  });
});

describe('the rest of spec 031 in the contracts', () => {
  it('is a premium feature with its cap and error codes, and asks for consent again', () => {
    expect(PremiumFeatureSchema.options).toContain('training_adaptation');
    expect(CappedFeatureSchema.options).toContain('training_adaptation');
    expect(PREMIUM_LIMITS.perDay).toEqual({ beta_premium: 1, beta_lab: 5 });
    expect(ApiErrorCodeSchema.options).toContain('adaptation_decided');
    expect(ApiErrorCodeSchema.options).toContain('adaptation_stale');
    expect(CONSENT_VERSION).toBe('2026-12-v21');
  });

  it('keeps the rules within their own limits', () => {
    const R = ADAPTATION_RULES;
    expect(R.swapsMax).toBeLessThan(R.changesMax);
    expect(R.raisesMaxCautious).toBeLessThan(R.changesMax);
    expect(R.blockedTiredDays).toBeLessThanOrEqual(R.deload.tiredDays);
    expect(R.stallSessions).toBeGreaterThan(R.sessionsInRow);
    expect(R.stallDays).toBeLessThan(R.windowWeeks * 7);
  });

  it('never has the birth date, weight, injuries or sleep in what the model sees (AC18)', () => {
    expect(Object.keys(TrainingAdaptationAiSliceSchema.shape).sort()).toEqual([
      'ageBand',
      'changes',
      'experience',
      'focus',
      'goal',
      'locale',
      'meanRpe',
      'memories',
      'tiredDays',
      'tiredSigns',
    ]);
  });

  it('keeps the next target of a routine exercise, optional for older clients (AC11)', () => {
    const exercise = {
      exerciseId: id,
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      durationS: null,
      restS: 90,
    };
    const next = { weightKg: 62.5, reps: 8, durationS: null, setAt: '2026-12-28T10:00:00Z' };
    const write = (extra: object) => ({
      name: 'Mi rutina',
      origin: 'user',
      templateKey: null,
      sessions: [{ id, name: 'A', exercises: [{ ...exercise, ...extra }] }],
      recordedAt: '2026-12-28T10:00:00Z',
    });
    const parsed = ProgramUpsertRequestSchema.parse(write({ next }));
    expect(parsed.sessions[0]!.exercises[0]!.next).toEqual(next);
    expect(ProgramUpsertRequestSchema.safeParse(write({})).success).toBe(true);
    expect(
      ProgramUpsertRequestSchema.safeParse(write({ next: { ...next, weightKg: 501 } })).success,
    ).toBe(false);
  });

  it('reads a stored proposal', () => {
    const adaptation = {
      weekStart: '2026-12-21',
      programId: id,
      status: 'no_change',
      changes: [],
      reasons: ['on_track'],
      inputs: { sessionsDone: 9, sessionsExpected: 9, meanRpe: 7.5, tiredDays: 0, tiredSigns: [] },
      rulesVersion: ADAPTATION_RULES.version,
      aiJobId: null,
      texts: null,
      appliedIds: [],
      createdAt: '2026-12-28T10:00:00Z',
      decidedAt: null,
    };
    expect(TrainingAdaptationSchema.parse(adaptation)).toEqual(adaptation);
  });
});
