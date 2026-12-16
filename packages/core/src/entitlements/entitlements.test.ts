import {
  ASSISTANT_LIMITS,
  FEEDBACK_LIMITS,
  LABEL_SCAN_LIMITS,
  MEAL_DRAFT_LIMITS,
  WORKOUT_DRAFT_LIMITS,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { canUse, MEAL_PLAN_MODES, PLANS } from './entitlements';

describe('canUse and the beta plan (spec 014 AC14)', () => {
  it('keeps the daily caps the AI routes have today', () => {
    expect(PLANS.beta).toEqual({
      label_scan: LABEL_SCAN_LIMITS.perDay,
      meal_photo: MEAL_DRAFT_LIMITS.photosPerDay,
      meal_text: MEAL_DRAFT_LIMITS.textsPerDay,
      daily_feedback: FEEDBACK_LIMITS.aiPerDay,
      workout_text: WORKOUT_DRAFT_LIMITS.textsPerDay,
      assistant: ASSISTANT_LIMITS.perDay,
      voice_command: 40,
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

describe('the meal plan mode (spec 025)', () => {
  it('gives the beta the free plan until the AI plan ships', () => {
    expect(MEAL_PLAN_MODES.beta).toBe('core');
  });
});
