import type { AssistantContext, SafetyFlag } from '@pt/contracts';

/**
 * Whether the coach may answer this person (spec 033 AC4): never with an eating-disorder signal or a
 * pregnancy, whose questions stay with the assistant. The plan and the daily cap are checked apart.
 */
export const coachOffered = (flags: readonly SafetyFlag[]): boolean =>
  !flags.includes('ed_soft_stop') && !flags.includes('pregnancy');

/**
 * The slice as the coach may read it: with a minor or a low BMI, no weight history and no logged average,
 * as `coachStats` answers them (AC7). The assistant keeps its own slice.
 */
export function coachContext(context: AssistantContext): AssistantContext {
  const { limits } = context.profile;
  if (!limits.includes('minor') && !limits.includes('low_bmi')) return context;
  const { review } = context;
  return {
    ...context,
    weightTrend: null,
    review: review && {
      ...review,
      summary: {
        ...review.summary,
        averageKcal: null,
        weightAverage: null,
        weightRatePerWeek: null,
      },
    },
  };
}
