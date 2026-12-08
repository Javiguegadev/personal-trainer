import { describe, expect, it } from 'vitest';
import { ApiErrorCodeSchema } from './errors';
import { CONSENT_VERSION } from './privacy';
import {
  PRO_LIMITS,
  ProClientOverviewQuerySchema,
  ProfessionalRequestSchema,
  ProLinkAcceptRequestSchema,
  ProLinkRedeemRequestSchema,
  ProScopesSchema,
} from './professional';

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
