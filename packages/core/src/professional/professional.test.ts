import { PRO_LIMITS } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { daysBetween } from '../dates';
import {
  canLinkProfessional,
  canRequestProfessional,
  clientToday,
  codeExpiresAt,
  formatLinkCode,
  generateLinkCode,
  isLinkCodeLive,
  isPendingLinkLive,
  normalizeLinkCode,
  pendingLinkExpiresAt,
  proAccess,
  proWeightsFrom,
  recordWrongCode,
  scopeAllows,
  scopesTaken,
  scopesWithinProfessions,
  shouldRecordView,
  sortScopes,
  wrongCodesLeft,
} from './professional';

const at = (iso: string) => new Date(iso);

describe('link codes (AC3, AC4)', () => {
  it('draws 8 characters of the alphabet from the injected randomness', () => {
    let i = 0;
    const code = generateLinkCode((n) => {
      expect(n).toBe(PRO_LIMITS.codeAlphabet.length);
      return i++ % n;
    });
    expect(code).toBe('ABCDEFGH');
    const last = generateLinkCode((n) => n - 1);
    expect(last).toBe('99999999');
    expect(() => generateLinkCode(() => 31)).toThrow();
  });

  it('reads a code as typed: case, spaces and dashes are forgiven', () => {
    expect(normalizeLinkCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(normalizeLinkCode('ABCD EFGH')).toBe('ABCDEFGH');
    expect(normalizeLinkCode('abcdefgh')).toBe('ABCDEFGH');
  });

  it('refuses a code of another length or with letters the alphabet leaves out', () => {
    expect(normalizeLinkCode('ABCDEFG')).toBeNull();
    expect(normalizeLinkCode('ABCDEFGHJ')).toBeNull();
    expect(normalizeLinkCode('ABCDEFG1')).toBeNull();
    expect(normalizeLinkCode('ABCDEFGO')).toBeNull();
    expect(normalizeLinkCode('')).toBeNull();
  });

  it('shows a code in two groups', () => {
    expect(formatLinkCode('ABCDEFGH')).toBe('ABCD-EFGH');
  });

  it('lives 24 hours', () => {
    const expires = codeExpiresAt(at('2026-12-08T10:00:00Z'));
    expect(expires.toISOString()).toBe('2026-12-09T10:00:00.000Z');
    expect(isLinkCodeLive(expires, at('2026-12-09T09:59:59Z'))).toBe(true);
    expect(isLinkCodeLive(expires, at('2026-12-09T10:00:00Z'))).toBe(false);
  });

  it('counts wrong codes in a window of an hour: the 11th answers 429', () => {
    let state = { count: 0, since: null as Date | null };
    const now = at('2026-12-08T10:00:00Z');
    for (let n = 0; n < PRO_LIMITS.wrongCodesPerHour; n++) {
      expect(wrongCodesLeft(state, now)).toBeGreaterThan(0);
      state = recordWrongCode(state, now);
    }
    expect(state.count).toBe(10);
    expect(wrongCodesLeft(state, at('2026-12-08T10:59:59Z'))).toBe(0);
    // The window starts with the first wrong code and ends an hour later.
    expect(wrongCodesLeft(state, at('2026-12-08T11:00:00Z'))).toBe(10);
    expect(recordWrongCode(state, at('2026-12-08T11:00:00Z'))).toEqual({
      count: 1,
      since: at('2026-12-08T11:00:00Z'),
    });
  });
});

describe('pending links (AC5)', () => {
  it('are gone 7 days after the request', () => {
    const requested = at('2026-12-01T10:00:00Z');
    expect(pendingLinkExpiresAt(requested).toISOString()).toBe('2026-12-08T10:00:00.000Z');
    expect(isPendingLinkLive(requested, at('2026-12-08T09:59:59Z'))).toBe(true);
    expect(isPendingLinkLive(requested, at('2026-12-08T10:00:00Z'))).toBe(false);
  });
});

describe('scopes (AC5–AC8)', () => {
  it('sorts the scopes: nutrition, then training', () => {
    expect(sortScopes(['training', 'nutrition'])).toEqual(['nutrition', 'training']);
    expect(sortScopes(['training'])).toEqual(['training']);
  });

  it('lets a link read and propose only within its scopes', () => {
    expect(scopeAllows(['nutrition'], 'nutrition')).toBe(true);
    expect(scopeAllows(['nutrition'], 'training')).toBe(false);
    expect(scopeAllows(['nutrition', 'training'], 'training')).toBe(true);
    expect(scopeAllows([], 'nutrition')).toBe(false);
  });

  it('offers only the professions of the professional', () => {
    expect(scopesWithinProfessions(['nutrition'], ['nutrition', 'training'])).toBe(true);
    expect(scopesWithinProfessions(['training'], ['nutrition'])).toBe(false);
    expect(scopesWithinProfessions(['nutrition', 'training'], ['training'])).toBe(false);
  });

  it('finds the scopes another active link of the client holds (AC7)', () => {
    const others = [
      { id: 'a', scopes: ['nutrition' as const] },
      { id: 'b', scopes: ['training' as const] },
    ];
    expect(scopesTaken(others, ['nutrition'], 'c')).toEqual(['nutrition']);
    expect(scopesTaken(others, ['nutrition', 'training'], 'c')).toEqual(['nutrition', 'training']);
    // The link itself, when its scopes change, does not take them from itself.
    expect(scopesTaken(others, ['nutrition'], 'a')).toEqual([]);
    expect(scopesTaken([], ['training'], 'c')).toEqual([]);
  });
});

describe('the professional side (AC1, AC2, AC21)', () => {
  it('takes a new request without one, or after a rejection', () => {
    expect(canRequestProfessional(null)).toBe(true);
    expect(canRequestProfessional('rejected')).toBe(true);
    expect(canRequestProfessional('pending')).toBe(false);
    expect(canRequestProfessional('approved')).toBe(false);
    expect(canRequestProfessional('suspended')).toBe(false);
  });

  it('lets only an approved professional in, with the reason otherwise', () => {
    expect(proAccess('approved')).toBeNull();
    expect(proAccess('pending')).toBe('professional_pending');
    expect(proAccess('suspended')).toBe('professional_suspended');
    expect(proAccess('rejected')).toBe('not_professional');
    expect(proAccess(null)).toBe('not_professional');
  });
});

describe('the client (AC9, AC22)', () => {
  it('needs to be an adult to link', () => {
    expect(canLinkProfessional('2008-12-08', '2026-12-08')).toBe(true);
    expect(canLinkProfessional('2008-12-09', '2026-12-08')).toBe(false);
  });

  it('records a professional read at most once an hour', () => {
    const now = at('2026-12-08T10:42:00Z');
    expect(shouldRecordView(null, now)).toBe(true);
    expect(shouldRecordView(at('2026-12-08T09:42:01Z'), now)).toBe(false);
    expect(shouldRecordView(at('2026-12-08T09:42:00Z'), now)).toBe(true);
  });

  it('reads the weights of the last 91 days up to the end of the range (AC8)', () => {
    expect(proWeightsFrom('2026-12-08')).toBe('2026-09-09');
    expect(daysBetween(proWeightsFrom('2026-12-08'), '2026-12-08') + 1).toBe(PRO_LIMITS.weightDays);
  });

  it("dates a client's day in Spain, with their day start", () => {
    // 00:30 in Madrid (UTC+1 in December): before a 02:00 day start it is still the 7th.
    expect(clientToday(at('2026-12-07T23:30:00Z'), 0)).toBe('2026-12-08');
    expect(clientToday(at('2026-12-07T23:30:00Z'), 120)).toBe('2026-12-07');
  });
});
