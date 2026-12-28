import {
  ASSISTANT_LIMITS,
  FEEDBACK_LIMITS,
  LABEL_SCAN_LIMITS,
  MEAL_DRAFT_LIMITS,
  MEMORY_LIMITS,
  PREMIUM_LIMITS,
  PremiumFeatureSchema,
  PremiumJobFeatureSchema,
  VOICE_COMMAND_LIMITS,
  WORKOUT_DRAFT_LIMITS,
  type CappedFeature,
  type MealPlanMode,
  type PlanId,
  type PremiumAccess,
  type PremiumFeature,
  type PremiumJobFeature,
} from '@pt/contracts';

/** The standard AI features' caps: the same on every beta plan (spec 028 AC9). */
const STANDARD_CAPS = {
  label_scan: LABEL_SCAN_LIMITS.perDay,
  meal_photo: MEAL_DRAFT_LIMITS.photosPerDay,
  meal_text: MEAL_DRAFT_LIMITS.textsPerDay,
  meal_correction: MEAL_DRAFT_LIMITS.correctionsPerDay,
  daily_feedback: FEEDBACK_LIMITS.aiPerDay,
  workout_text: WORKOUT_DRAFT_LIMITS.textsPerDay,
  assistant: ASSISTANT_LIMITS.perDay,
  voice_command: VOICE_COMMAND_LIMITS.perDay,
  memory: MEMORY_LIMITS.perDay,
} as const;

/**
 * What each plan allows (spec 014 AC14, spec 028 AC9): the daily cap of every AI feature, per user and
 * UTC day. A premium feature with cap 0 is not on the plan (403 `not_entitled`). E6 maps the paid tiers.
 */
export const PLANS: Record<PlanId, Record<CappedFeature, number>> = {
  beta: {
    ...STANDARD_CAPS,
    meal_plan: 0,
    workout_program: 0,
    training_adaptation: 0,
    coach: 0,
    weekly_insights: 0,
  },
  beta_premium: {
    ...STANDARD_CAPS,
    meal_plan: PREMIUM_LIMITS.perDay.beta_premium,
    workout_program: PREMIUM_LIMITS.perDay.beta_premium,
    training_adaptation: PREMIUM_LIMITS.perDay.beta_premium,
    coach: PREMIUM_LIMITS.coachPerDay.beta_premium,
    weekly_insights: PREMIUM_LIMITS.insightsPerDay.beta_premium,
  },
  beta_lab: {
    ...STANDARD_CAPS,
    meal_plan: PREMIUM_LIMITS.perDay.beta_lab,
    workout_program: PREMIUM_LIMITS.perDay.beta_lab,
    training_adaptation: PREMIUM_LIMITS.perDay.beta_lab,
    coach: PREMIUM_LIMITS.coachPerDay.beta_lab,
    weekly_insights: PREMIUM_LIMITS.insightsPerDay.beta_lab,
  },
};

/**
 * Who chooses the dishes of a proposed menu on each plan (spec 025): `core` (the free plan) on `beta`, the
 * AI (part c) on the premium plans, within their daily cap of `meal_plan` jobs.
 */
export const MEAL_PLAN_MODES: Record<PlanId, MealPlanMode> = {
  beta: 'core',
  beta_premium: 'ai',
  beta_lab: 'ai',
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

/**
 * The plan of an account in the beta (spec 028 AC8): a lab account gets `beta_lab`, everyone else
 * `beta_premium` once `PREMIUM_AI_ACCESS=beta`; `off` turns the premium features off for all.
 */
export function planFor({ lab, access }: { lab: boolean; access: PremiumAccess }): PlanId {
  if (access === 'off') return 'beta';
  if (lab) return 'beta_lab';
  return access === 'beta' ? 'beta_premium' : 'beta';
}

/** A premium feature stops at the premium share of the budget. */
export function isPremiumFeature(feature: string): feature is PremiumFeature {
  return PremiumFeatureSchema.safeParse(feature).success;
}

/** A premium feature whose uses are its AI jobs; the coach and the weekly insights count their calls. */
export function isPremiumJobFeature(feature: string): feature is PremiumJobFeature {
  return PremiumJobFeatureSchema.safeParse(feature).success;
}

/** Whether a plan has any premium feature (Profile's "Plan: Beta con IA avanzada", AC12). */
export function isPremiumPlan(plan: PlanId): boolean {
  return PremiumFeatureSchema.options.some((feature) => PLANS[plan][feature] > 0);
}
