import { InviteEmailSchema, PRO_LIMITS, type ProStatus } from '@pt/contracts';

export type ProReviewCommand =
  | { action: 'list' }
  | { action: 'approve'; email: string }
  | { action: 'reject'; email: string; reason: string }
  | { action: 'suspend'; email: string; reason: string | null };

export const PRO_REVIEW_USAGE = [
  'Usage: pnpm --filter @pt/db pro:review <command>',
  '  list                       list the professional requests, pending first',
  '  approve <email>            approve a pending or suspended professional',
  '  reject <email> <reason>    reject a pending request; the reason is shown to them (Spanish)',
  '  suspend <email> [reason]   suspend a professional: every client access stops at once',
].join('\n');

/** The `pro:review` arguments (spec 022 AC2), or the reason they are wrong. */
export function parseProReviewCommand(
  args: readonly string[],
): ProReviewCommand | { error: string } {
  const [action, rawEmail, ...rest] = args;
  if (action === 'list') {
    return rawEmail === undefined ? { action } : { error: '"list" takes no arguments' };
  }
  if (action !== 'approve' && action !== 'reject' && action !== 'suspend') {
    return { error: `Unknown command "${action ?? ''}"` };
  }
  const email = InviteEmailSchema.safeParse(rawEmail ?? '');
  if (!email.success) return { error: `Not an email: "${rawEmail ?? ''}"` };
  const reason = rest.join(' ').trim();
  if (reason.length > PRO_LIMITS.reasonMax) {
    return { error: `The reason is longer than ${PRO_LIMITS.reasonMax} characters` };
  }
  if (action === 'approve') {
    return reason === '' ? { action, email: email.data } : { error: '"approve" takes one email' };
  }
  if (action === 'reject') {
    return reason === ''
      ? { error: '"reject" needs a reason, shown to the professional' }
      : { action, email: email.data, reason };
  }
  return { action, email: email.data, reason: reason === '' ? null : reason };
}

/** The statuses each command moves from: a review never skips the request (AC2). */
export const PRO_REVIEW_FROM: Record<Exclude<ProReviewCommand['action'], 'list'>, ProStatus[]> = {
  approve: ['pending', 'suspended'],
  reject: ['pending'],
  suspend: ['pending', 'approved'],
};

export const PRO_REVIEW_TO = {
  approve: 'approved',
  reject: 'rejected',
  suspend: 'suspended',
} as const satisfies Record<Exclude<ProReviewCommand['action'], 'list'>, ProStatus>;
