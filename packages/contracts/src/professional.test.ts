import { describe, expect, it } from 'vitest';
import { ApiErrorCodeSchema } from './errors';
import { CONSENT_VERSION } from './privacy';
import {
  PRO_LIMITS,
  ProClientOverviewQuerySchema,
  ProfessionalRequestSchema,
  ProLinkAcceptRequestSchema,
  ProLinkEventSchema,
  ProLinkRedeemRequestSchema,
  ProposalAcceptRequestSchema,
  ProposalRejectRequestSchema,
  ProposalRequestSchema,
  ProScopesSchema,
} from './professional';

const TIME = '2026-12-09T10:00:00.000Z';

const request = {
  professions: ['nutrition'],
  fullName: 'Ana García López',
  registryBody: 'CODINMA',
  registryNumber: 'AND-00123',
  country: 'ES',
};

describe('professional contracts (spec 022)', () => {
  it('raises the consent version: the text names the professionals', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v13');
  });

  it('has the error codes of the spec', () => {
    for (const code of [
      'not_professional',
      'professional_pending',
      'professional_suspended',
      'professional_exists',
      'adult_only',
      'client_limit',
      'scope_taken',
      'targets_not_allowed',
      'stale',
    ]) {
      expect(ApiErrorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it('codes use 8 characters without look-alikes (AC3)', () => {
    expect(PRO_LIMITS.codeAlphabet).toHaveLength(31);
    expect(PRO_LIMITS.codeAlphabet).not.toMatch(/[IL01O]/);
    expect(PRO_LIMITS.codeLength).toBe(8);
  });

  describe('the request (AC1)', () => {
    it('takes one or both professions, a name and the register when there is one', () => {
      expect(ProfessionalRequestSchema.safeParse(request).success).toBe(true);
      expect(
        ProfessionalRequestSchema.safeParse({
          ...request,
          professions: ['training', 'nutrition'],
          registryBody: null,
          registryNumber: null,
        }).success,
      ).toBe(true);
    });

    it('refuses no profession, a repeated one, a short name, another country', () => {
      for (const bad of [
        { professions: [] },
        { professions: ['nutrition', 'nutrition'] },
        { professions: ['physio'] },
        { fullName: 'An' },
        { country: 'FR' },
        { registryBody: '' },
      ]) {
        expect(ProfessionalRequestSchema.safeParse({ ...request, ...bad }).success).toBe(false);
      }
    });

    it('needs the registering body when a number is given', () => {
      const result = ProfessionalRequestSchema.safeParse({ ...request, registryBody: null });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['registryBody']);
    });
  });

  it('redeems a code as typed, with a label of up to 40 characters (AC4)', () => {
    expect(
      ProLinkRedeemRequestSchema.safeParse({ code: ' abcd-efgh ', clientLabel: 'María L.' })
        .success,
    ).toBe(true);
    expect(
      ProLinkRedeemRequestSchema.safeParse({ code: 'ABCDEFGH', clientLabel: 'x'.repeat(41) })
        .success,
    ).toBe(false);
    expect(ProLinkRedeemRequestSchema.safeParse({ code: '', clientLabel: 'María' }).success).toBe(
      false,
    );
  });

  it('accepts a link only with the current consent version (AC5)', () => {
    expect(
      ProLinkAcceptRequestSchema.safeParse({
        scopes: ['nutrition'],
        consentVersion: CONSENT_VERSION,
      }).success,
    ).toBe(true);
    expect(
      ProLinkAcceptRequestSchema.safeParse({ scopes: ['nutrition'], consentVersion: '2026-12-v12' })
        .success,
    ).toBe(false);
    expect(ProScopesSchema.safeParse([]).success).toBe(false);
  });

  describe('proposals (part b)', () => {
    const food = {
      localDate: '2026-12-10',
      mealType: 'lunch',
      foodId: '00000000-0000-4000-8000-000000000001',
      portion: { kind: 'grams', grams: 150 },
    };
    const session = {
      kind: 'gym',
      localDate: '2026-12-11',
      startMinute: null,
      name: null,
      minutes: 60,
      programSessionId: '00000000-0000-4000-8000-000000000002',
      repeatWorkoutId: null,
    };
    const plan = (mealItems: unknown[], workouts: unknown[]) => ({
      payload: { kind: 'plan', mealItems, workouts },
      note: null,
    });

    it('has the error codes of part (b)', () => {
      for (const code of ['proposals_limit', 'proposal_decided', 'proposal_expired']) {
        expect(ApiErrorCodeSchema.safeParse(code).success).toBe(true);
      }
    });

    it('takes a plan of meals, sessions or both, never an empty one (AC11, D32)', () => {
      expect(ProposalRequestSchema.safeParse(plan([food], [])).success).toBe(true);
      expect(ProposalRequestSchema.safeParse(plan([], [session])).success).toBe(true);
      expect(ProposalRequestSchema.safeParse(plan([food], [session])).success).toBe(true);
      const empty = ProposalRequestSchema.safeParse(plan([], []));
      expect(empty.success).toBe(false);
      expect(empty.error?.issues[0]?.message).toBe('empty_plan');
    });

    it("keeps the planner's rules for a proposed session (AC11)", () => {
      const both = { ...session, repeatWorkoutId: '00000000-0000-4000-8000-000000000003' };
      expect(ProposalRequestSchema.safeParse(plan([], [both])).success).toBe(false);
      const wrongKind = {
        kind: 'cardio',
        activity: 'football',
        name: null,
        minutes: 60,
        isMatch: false,
        localDate: '2026-12-11',
        startMinute: null,
      };
      expect(ProposalRequestSchema.safeParse(plan([], [wrongKind])).success).toBe(false);
    });

    it('takes a note of up to 500 characters, null when empty (AC11)', () => {
      const note = (value: unknown) =>
        ProposalRequestSchema.safeParse({ ...plan([food], []), note: value }).success;
      expect(note('x'.repeat(PRO_LIMITS.noteMax))).toBe(true);
      expect(note('x'.repeat(PRO_LIMITS.noteMax + 1))).toBe(false);
      expect(note('   ')).toBe(false);
    });

    it('takes whole kcal and grams for targets, within sanity bounds (AC13)', () => {
      const targets = (t: Record<string, number>) =>
        ProposalRequestSchema.safeParse({
          payload: {
            kind: 'targets',
            targets: { kcal: 2000, proteinG: 120, carbsG: 230, fatG: 65, ...t },
          },
          note: 'Para tu media maratón',
        }).success;
      expect(targets({})).toBe(true);
      expect(targets({ kcal: 2000.5 })).toBe(false);
      expect(targets({ kcal: 0 })).toBe(false);
      expect(targets({ fatG: -1 })).toBe(false);
      expect(targets({ kcal: PRO_LIMITS.proposalKcalMax + 1 })).toBe(false);
    });

    it('takes a routine with the base it was copied from (AC12, AC16)', () => {
      const routine = {
        kind: 'routine',
        program: {
          name: 'Fuerza 3 días',
          origin: 'user',
          templateKey: null,
          sessions: [{ id: '00000000-0000-4000-8000-000000000004', name: 'A', exercises: [] }],
        },
        base: { programId: '00000000-0000-4000-8000-000000000005', recordedAt: TIME },
      };
      expect(ProposalRequestSchema.safeParse({ payload: routine, note: null }).success).toBe(true);
      expect(
        ProposalRequestSchema.safeParse({ payload: { ...routine, base: null }, note: null })
          .success,
      ).toBe(true);
      expect(
        ProposalRequestSchema.safeParse({
          payload: { ...routine, program: { ...routine.program, sessions: [] } },
          note: null,
        }).success,
      ).toBe(false);
    });

    it('adds to the plan unless the client replaces it (AC15, D27)', () => {
      expect(ProposalAcceptRequestSchema.parse({}).replacePlanned).toBe(false);
      expect(ProposalRejectRequestSchema.safeParse({ reason: null }).success).toBe(true);
      expect(ProposalRejectRequestSchema.safeParse({ reason: '' }).success).toBe(false);
    });

    it('reads the history of part (a) without a proposal kind (AC9)', () => {
      const event = ProLinkEventSchema.parse({
        kind: 'accepted',
        at: TIME,
        scopes: ['nutrition'],
        endedBy: null,
      });
      expect(event.proposalKind).toBeNull();
    });
  });

  it('reads at most a month of days, in order (AC8)', () => {
    expect(
      ProClientOverviewQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success,
    ).toBe(true);
    expect(
      ProClientOverviewQuerySchema.safeParse({ from: '2026-12-01', to: '2027-01-01' }).success,
    ).toBe(false);
    expect(
      ProClientOverviewQuerySchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success,
    ).toBe(false);
  });
});
