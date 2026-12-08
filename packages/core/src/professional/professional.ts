import {
  PRO_LIMITS,
  ProfessionSchema,
  type ApiErrorCode,
  type Profession,
  type ProScope,
  type ProStatus,
} from '@pt/contracts';
import { addDays, computeAge, localToday } from '../dates';
import { SAFETY_RULES } from '../safety/profile';

/**
 * Professional accounts (spec 022 part a): the link code, the expiries, the scopes and who may do
 * what. Pure: the clock and the randomness are injected by the API.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The clients are in Spain in the beta (the request's country): a client's day is read in Madrid's
 * time with their own day start (spec 010), when the API dates something for them.
 */
export const PRO_CLIENT_TIME_ZONE = 'Europe/Madrid';

export function clientToday(now: Date, dayStartMinute: number): string {
  return localToday(now, dayStartMinute, PRO_CLIENT_TIME_ZONE);
}

// ── Codes (AC3, AC4) ──────────────────────────────────────────────────────────────────────────────

/**
 * A new code of 8 characters. `randomIndex(n)` must give a uniform integer in [0, n) from a secure
 * source (the API uses `crypto.randomInt`).
 */
export function generateLinkCode(randomIndex: (n: number) => number): string {
  const alphabet = PRO_LIMITS.codeAlphabet;
  let code = '';
  for (let i = 0; i < PRO_LIMITS.codeLength; i++) {
    const index = randomIndex(alphabet.length);
    if (!Number.isInteger(index) || index < 0 || index >= alphabet.length) {
      throw new Error('randomIndex out of range');
    }
    code += alphabet[index];
  }
  return code;
}

/** The code as typed, in upper case without spaces or dashes; null when it cannot be a code. */
export function normalizeLinkCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== PRO_LIMITS.codeLength) return null;
  for (const char of code) if (!PRO_LIMITS.codeAlphabet.includes(char)) return null;
  return code;
}

/** "ABCD-EFGH": easier to read aloud and to type. */
export function formatLinkCode(code: string): string {
  const half = PRO_LIMITS.codeLength / 2;
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

export function codeExpiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + PRO_LIMITS.codeTtlHours * HOUR_MS);
}

export function isLinkCodeLive(expiresAt: Date, now: Date): boolean {
  return now.getTime() < expiresAt.getTime();
}

/** The wrong codes a professional entered in the current window of an hour (D2). */
export interface WrongCodes {
  count: number;
  /** The first wrong code of the window; null without one. */
  since: Date | null;
}

const windowOpen = (state: WrongCodes, now: Date) =>
  state.since !== null && now.getTime() - state.since.getTime() < HOUR_MS;

/** How many wrong codes are left before 429. */
export function wrongCodesLeft(state: WrongCodes, now: Date): number {
  const used = windowOpen(state, now) ? state.count : 0;
  return Math.max(0, PRO_LIMITS.wrongCodesPerHour - used);
}

/** The state after one more wrong code: a closed window starts again. */
export function recordWrongCode(state: WrongCodes, now: Date): WrongCodes {
  return windowOpen(state, now)
    ? { count: state.count + 1, since: state.since }
    : { count: 1, since: now };
}

// ── Links (AC5–AC9) ───────────────────────────────────────────────────────────────────────────────

export function pendingLinkExpiresAt(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + PRO_LIMITS.pendingLinkDays * DAY_MS);
}

/** A pending link not accepted within 7 days is gone (AC5, D3). */
export function isPendingLinkLive(requestedAt: Date, now: Date): boolean {
  return now.getTime() < pendingLinkExpiresAt(requestedAt).getTime();
}

/** Nutrition first, then training, each once. */
export function sortScopes(scopes: readonly ProScope[]): ProScope[] {
  return ProfessionSchema.options.filter((scope) => scopes.includes(scope));
}

/** Whether a link with these scopes may read or propose this part (AC8, AC21). */
export function scopeAllows(scopes: readonly ProScope[], part: ProScope): boolean {
  return scopes.includes(part);
}

/** A client chooses the scopes within the professional's professions (AC5). */
export function scopesWithinProfessions(
  scopes: readonly ProScope[],
  professions: readonly Profession[],
): boolean {
  return scopes.every((scope) => professions.includes(scope));
}

/**
 * The scopes wanted that another active link of the client already holds (AC7): the client ends that
 * link first. `linkId` is the link being accepted or changed, which never takes them from itself.
 */
export function scopesTaken(
  activeLinks: readonly { id: string; scopes: readonly ProScope[] }[],
  wanted: readonly ProScope[],
  linkId: string,
): ProScope[] {
  const held = new Set(activeLinks.filter((l) => l.id !== linkId).flatMap((l) => l.scopes));
  return sortScopes(wanted.filter((scope) => held.has(scope)));
}

/** The first day of the overview's weight series: the last `weightDays` days up to `to` (AC8). */
export function proWeightsFrom(to: string): string {
  return addDays(to, -(PRO_LIMITS.weightDays - 1));
}

/** `last_viewed_at` is written at most once an hour (AC9). */
export function shouldRecordView(lastViewedAt: Date | null, now: Date): boolean {
  if (lastViewedAt === null) return true;
  return now.getTime() - lastViewedAt.getTime() >= PRO_LIMITS.viewRecordMinutes * 60_000;
}

// ── Who may do what (AC1, AC2, AC21, AC22) ────────────────────────────────────────────────────────

/** A request is taken without a professional side, or after a rejection (AC1, AC2). */
export function canRequestProfessional(status: ProStatus | null): boolean {
  return status === null || status === 'rejected';
}

/** Null for an approved professional; else the 403 code of every `/pro/*` route (AC2, AC21). */
export function proAccess(
  status: ProStatus | null,
): Extract<
  ApiErrorCode,
  'professional_pending' | 'professional_suspended' | 'not_professional'
> | null {
  switch (status) {
    case 'approved':
      return null;
    case 'pending':
      return 'professional_pending';
    case 'suspended':
      return 'professional_suspended';
    default:
      return 'not_professional';
  }
}

/** Only an adult can give a professional access (AC22). */
export function canLinkProfessional(birthDate: string, today: string): boolean {
  return computeAge(birthDate, today) >= SAFETY_RULES.adultAge;
}
