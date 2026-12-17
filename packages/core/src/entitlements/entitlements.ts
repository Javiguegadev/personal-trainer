import {
  ASSISTANT_LIMITS,
  FEEDBACK_LIMITS,
  LABEL_SCAN_LIMITS,
  MEAL_DRAFT_LIMITS,
  PREMIUM_LIMITS,
  VOICE_COMMAND_LIMITS,
  WORKOUT_DRAFT_LIMITS,
  type CappedFeature,
  type MealPlanMode,
  type PlanId,
} from '@pt/contracts';

/** The standard AI features' caps: the same on every beta plan (spec 028 AC9). */
const STANDARD_CAPS = {
  label_scan: LABEL_SCAN_LIMITS.perDay,
  meal_photo: MEAL_DRAFT_LIMITS.photosPerDay,
  meal_text: MEAL_DRAFT_LIMITS.textsPerDay,
  daily_feedback: FEEDBACK_LIMITS.aiPerDay,
  workout_text: WORKOUT_DRAFT_LIMITS.textsPerDay,
  assistant: ASSISTANT_LIMITS.perDay,
  voice_command: VOICE_COMMAND_LIMITS.perDay,
} as const;

/**
 * What each plan allows (spec 014 AC14, spec 028 AC9): the daily cap of every AI feature, per user and
 * UTC day. A premium feature with cap 0 is not on the plan (403 `not_entitled`). E6 maps the paid tiers.
 */
export const PLANS: Record<PlanId, Record<CappedFeature, number>> = {
  beta: { ...STANDARD_CAPS, meal_plan: 0, workout_program: 0 },
  beta_premium: {
    ...STANDARD_CAPS,
    meal_plan: PREMIUM_LIMITS.perDay.beta_premium,
    workout_program: PREMIUM_LIMITS.perDay.beta_premium,
  },
  beta_lab: {
    ...STANDARD_CAPS,
    meal_plan: PREMIUM_LIMITS.perDay.beta_lab,
    workout_program: PREMIUM_LIMITS.perDay.beta_lab,
  },
};

/**
 * Who chooses the dishes of a proposed menu on each plan (spec 025): `core` (the free plan) on every plan
 * until part (c) ships the AI plan and turns it to `ai` on the premium plans (spec 028 Assumptions).
 */
export const MEAL_PLAN_MODES: Record<PlanId, MealPlanMode> = {
  beta: 'core',
  beta_premium: 'core',
  beta_lab: 'core',
};

/** Whether the plan allows one more use of `feature` after `usedToday` uses this UTC day. */
export function canUse(
  plan: PlanId,
  feature: CappedFeature,
  usedToday: number,
): { allowed: boolean; remaining: number; cap: number } {
  const cap = PLANS[plan][feature];
  const remaining = Math.max(0, cap - usedToday);
  return { allowed: remaining > 0, remaining, cap };
}
