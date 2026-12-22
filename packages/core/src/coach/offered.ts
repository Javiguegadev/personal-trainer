import type { SafetyFlag } from '@pt/contracts';

/**
 * Whether the coach may answer this person (spec 033 AC4): never with an eating-disorder signal or a
 * pregnancy, whose questions stay with the assistant. The plan and the daily cap are checked apart.
 */
export const coachOffered = (flags: readonly SafetyFlag[]): boolean =>
  !flags.includes('ed_soft_stop') && !flags.includes('pregnancy');
