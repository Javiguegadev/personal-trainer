import {
  ASSISTANT_LIMITS,
  CappedFeatureSchema,
  FEEDBACK_LIMITS,
  LABEL_SCAN_LIMITS,
  MEAL_DRAFT_LIMITS,
  PREMIUM_LIMITS,
  PremiumFeatureSchema,
  WORKOUT_DRAFT_LIMITS,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  canUse,
  isPremiumFeature,
  isPremiumJobFeature,
  isPremiumPlan,
  MEAL_PLAN_MODES,
  planFor,
  PLANS,
} from './entitlements';

describe('canUse and the beta plan (spec 014 AC14)', () => {
  it('keeps the daily caps the AI routes have today', () => {
    expect(PLANS.beta).toEqual({
      label_scan: LABEL_SCAN_LIMITS.perDay,
      meal_photo: MEAL_DRAFT_LIMITS.photosPerDay,
      meal_text: MEAL_DRAFT_LIMITS.textsPerDay,
      meal_correction: 20,
      daily_feedback: FEEDBACK_LIMITS.aiPerDay,
      workout_text: WORKOUT_DRAFT_LIMITS.textsPerDay,
      assistant: ASSISTANT_LIMITS.perDay,
      voice_command: 40,
      memory: 25,
      meal_plan: 0,
      workout_program: 0,
      training_adaptation: 0,
      coach: 0,
      weekly_insights: 0,
    });
  });

  it('allows a feature until its daily cap', () => {
    expect(canUse('beta', 'meal_text', 0)).toEqual({ allowed: true, remaining: 40, cap: 40 });
    expect(canUse('beta', 'meal_text', 39)).toEqual({ allowed: true, remaining: 1, cap: 40 });
    expect(canUse('beta', 'meal_text', 40)).toEqual({ allowed: false, remaining: 0, cap: 40 });
    expect(canUse('beta', 'label_scan', 25)).toEqual({ allowed: false, remaining: 0, cap: 20 });
  });

  it('allows 20 assistant questions a day (spec 015 AC15)', () => {
    expect(canUse('beta', 'assistant', 19)).toEqual({ allowed: true, remaining: 1, cap: 20 });
    expect(canUse('beta', 'assistant', 20)).toEqual({ allowed: false, remaining: 0, cap: 20 });
  });

  it('allows 40 voice commands a day (spec 021 AC19)', () => {
    expect(canUse('beta', 'voice_command', 39)).toEqual({ allowed: true, remaining: 1, cap: 40 });
    expect(canUse('beta', 'voice_command', 40)).toEqual({ allowed: false, remaining: 0, cap: 40 });
  });
});

describe('the premium beta plans (spec 028 AC9)', () => {
  it('keep the standard caps of the beta plan', () => {
    for (const plan of ['beta_premium', 'beta_lab'] as const) {
      for (const feature of CappedFeatureSchema.options) {
        if (PremiumFeatureSchema.safeParse(feature).success) continue;
        expect(PLANS[plan][feature], feature).toBe(PLANS.beta[feature]);
      }
    }
  });

  it('give the premium features a few uses a day, more to the lab', () => {
    expect(canUse('beta', 'meal_plan', 0)).toEqual({ allowed: false, remaining: 0, cap: 0 });
    expect(canUse('beta_premium', 'meal_plan', 0)).toEqual({ allowed: true, remaining: 1, cap: 1 });
    expect(canUse('beta_premium', 'workout_program', 1).allowed).toBe(false);
    expect(canUse('beta_lab', 'workout_program', 4)).toEqual({
      allowed: true,
      remaining: 1,
      cap: 5,
    });
    expect(canUse('beta_premium', 'coach', 4)).toEqual({ allowed: true, remaining: 1, cap: 5 });
    expect(PLANS.beta_lab.coach).toBe(10);
    expect(canUse('beta_premium', 'weekly_insights', 2).remaining).toBe(1);
    expect(PLANS.beta_lab.weekly_insights).toBe(10);
    expect(PLANS.beta_lab.meal_plan).toBe(PREMIUM_LIMITS.perDay.beta_lab);
  });
});

describe('the meal plan mode (spec 025)', () => {
  it('gives the beta the free plan and the premium plans the AI plan (part c)', () => {
    expect(MEAL_PLAN_MODES).toEqual({ beta: 'core', beta_premium: 'ai', beta_lab: 'ai' });
  });
});

describe('the plan of an account in the beta (spec 028 AC8)', () => {
  it('gives a lab account the lab plan unless premium is off', () => {
    expect(planFor({ lab: true, access: 'lab' })).toBe('beta_lab');
    expect(planFor({ lab: true, access: 'beta' })).toBe('beta_lab');
    expect(planFor({ lab: true, access: 'off' })).toBe('beta');
  });

  it('gives everyone else the premium plan only when it is open to the beta', () => {
    expect(planFor({ lab: false, access: 'beta' })).toBe('beta_premium');
    expect(planFor({ lab: false, access: 'lab' })).toBe('beta');
    expect(planFor({ lab: false, access: 'off' })).toBe('beta');
  });

  it('knows the premium features and plans', () => {
    expect(isPremiumFeature('meal_plan')).toBe(true);
    expect(isPremiumFeature('workout_program')).toBe(true);
    expect(isPremiumFeature('assistant')).toBe(false);
    expect(isPremiumFeature('coach')).toBe(true);
    expect(isPremiumJobFeature('coach')).toBe(false);
    expect(isPremiumJobFeature('meal_plan')).toBe(true);
    expect(isPremiumPlan('beta')).toBe(false);
    expect(isPremiumPlan('beta_premium')).toBe(true);
    expect(isPremiumPlan('beta_lab')).toBe(true);
  });
});
