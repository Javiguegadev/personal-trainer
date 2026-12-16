import {
  ASSISTANT_LIMITS,
  FEEDBACK_LIMITS,
  LABEL_SCAN_LIMITS,
  MEAL_DRAFT_LIMITS,
  VOICE_COMMAND_LIMITS,
  WORKOUT_DRAFT_LIMITS,
  type CappedFeature,
  type MealPlanMode,
  type PlanId,
} from '@pt/contracts';

/**
 * What each plan allows (spec 014 AC14): the daily cap of every AI feature, per user and UTC day. Only
 * `beta` until E6 adds the paid plans; its caps are the ones each feature's spec set.
 */
export const PLANS: Record<PlanId, Record<CappedFeature, number>> = {
  beta: {
    label_scan: LABEL_SCAN_LIMITS.perDay,
    meal_photo: MEAL_DRAFT_LIMITS.photosPerDay,
    meal_text: MEAL_DRAFT_LIMITS.textsPerDay,
    daily_feedback: FEEDBACK_LIMITS.aiPerDay,
    workout_text: WORKOUT_DRAFT_LIMITS.textsPerDay,
    assistant: ASSISTANT_LIMITS.perDay,
    voice_command: VOICE_COMMAND_LIMITS.perDay,
  },
};

/**
 * Who chooses the dishes of a proposed menu on each plan (spec 025): `core` (the free plan) until part
 * (c) ships the AI plan; E6 maps the paid tiers.
 */
export const MEAL_PLAN_MODES: Record<PlanId, MealPlanMode> = { beta: 'core' };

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
