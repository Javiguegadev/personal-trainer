import { z } from 'zod';
import { MealPlanModeSchema } from './meal-plan';

/**
 * The plans a user can be on (spec 014 AC14, spec 028 AC8). Until E6 adds the paid plans and the
 * `entitlements` table, three beta plans: `beta` (no premium feature), `beta_premium` (every beta user
 * once `PREMIUM_AI_ACCESS=beta`) and `beta_lab` (the accounts marked `lab` on the invite list).
 * `canUse()` in @pt/core holds what each plan allows.
 */
export const PlanIdSchema = z.enum(['beta', 'beta_premium', 'beta_lab']);
export type PlanId = z.infer<typeof PlanIdSchema>;

/** The premium features that run as AI jobs (ADR 009, spec 028): a use is a job. */
export const PremiumJobFeatureSchema = z.enum([
  'meal_plan',
  'workout_program',
  'training_adaptation',
]);
export type PremiumJobFeature = z.infer<typeof PremiumJobFeatureSchema>;

/**
 * The premium AI features, whose model calls stop at `PREMIUM_LIMITS.budgetShare` of the day's AI
 * budget (spec 028 AC13): the jobs, and the coach (spec 033) and the weekly insights (spec 035), which
 * answer in the request and are counted by their `ai_usage` rows.
 */
export const PremiumFeatureSchema = z.enum([
  ...PremiumJobFeatureSchema.options,
  'coach',
  'weekly_insights',
]);
export type PremiumFeature = z.infer<typeof PremiumFeatureSchema>;

/**
 * The AI features with a daily cap per user and UTC day. The names are the ones stored in
 * `ai_usage.feature` (`AiFeature` in @pt/ai), so the usage of a day is counted by name; the uses
 * of a `PremiumJobFeature` are its jobs (spec 028 Assumptions).
 */
export const CappedFeatureSchema = z.enum([
  'label_scan',
  'meal_photo',
  'meal_text',
  'meal_correction',
  'daily_feedback',
  'workout_text',
  'assistant',
  'voice_command',
  'memory',
  ...PremiumFeatureSchema.options,
]);
export type CappedFeature = z.infer<typeof CappedFeatureSchema>;

/**
 * Who gets the premium features in the beta (`PREMIUM_AI_ACCESS`, spec 028 AC8): nobody, the lab
 * accounts (the default) or every beta user.
 */
export const PremiumAccessSchema = z.enum(['off', 'lab', 'beta']);
export type PremiumAccess = z.infer<typeof PremiumAccessSchema>;

/** The premium side of the beta plans (spec 028 AC9, AC13). The caps are confirmed by 025c and 030. */
export const PREMIUM_LIMITS = {
  /** Jobs of each kind per user and UTC day; `beta` has none. */
  perDay: { beta_premium: 1, beta_lab: 5 },
  /** Coach answers per user and UTC day (spec 033); provisional until its eval gives the real cost. */
  coachPerDay: { beta_premium: 5, beta_lab: 10 },
  /** Calls for the weekly insights per user and UTC day (spec 035), under the limit of each week. */
  insightsPerDay: { beta_premium: 3, beta_lab: 10 },
  /** Premium model calls stop once the day's AI spend reaches this share of the budget (AC13). */
  budgetShare: 0.75,
} as const;

/** A capped feature's daily cap on the user's plan and what is left of it today (UTC day). */
export const FeatureAllowanceSchema = z.object({
  cap: z.number().int().min(0),
  remaining: z.number().int().min(0),
});
export type FeatureAllowance = z.infer<typeof FeatureAllowanceSchema>;

/** `GET /me/entitlements` (spec 028 AC10): what the user's plan allows today. */
export const EntitlementsResponseSchema = z.object({
  plan: PlanIdSchema,
  /** Any premium feature is on for the plan (Profile's "Plan: Beta con IA avanzada", AC12). */
  premium: z.boolean(),
  features: z.record(CappedFeatureSchema, FeatureAllowanceSchema),
  /** Who chooses the dishes of a proposed menu (spec 025). */
  mealPlanMode: MealPlanModeSchema,
});
export type EntitlementsResponse = z.infer<typeof EntitlementsResponseSchema>;
