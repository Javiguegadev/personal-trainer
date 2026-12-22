import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import { ApiErrorCodeSchema } from './errors';
import {
  MEAL_PLAN_AI_LIMITS,
  MealPlanAiOutputSchema,
  MealPlanAiReasonSchema,
  MealPlanAiRequestSchema,
  MealPlanAiSafetyResponseSchema,
  MealPlanAiSliceSchema,
} from './meal-plan-ai';

const request = {
  days: ['2026-12-21', '2026-12-22'],
  mealsPerDay: 4,
  maxPrepMinutes: 30,
  useOwnRecipes: false,
  seed: 0,
  preference: 'cenas rápidas entre semana',
  locale: 'es',
  localDate: '2026-12-18',
  clientRequestId: '00000000-0000-4000-8000-000000000001',
};

describe('MealPlanAiRequestSchema (spec 025 AC10)', () => {
  it('takes the form, a preference, the locale and a request id', () => {
    expect(MealPlanAiRequestSchema.parse(request)).toEqual(request);
    expect(MealPlanAiRequestSchema.parse({ ...request, preference: '  ' }).preference).toBe('');
  });

  it('caps the preference at 200 characters and needs the request id', () => {
    const long = 'a'.repeat(MEAL_PLAN_AI_LIMITS.preferenceMax + 1);
    expect(MealPlanAiRequestSchema.safeParse({ ...request, preference: long }).success).toBe(false);
    expect(
      MealPlanAiRequestSchema.safeParse({ ...request, preference: long.slice(1) }).success,
    ).toBe(true);
    expect(
      MealPlanAiRequestSchema.safeParse({ ...request, clientRequestId: undefined }).success,
    ).toBe(false);
  });

  it('keeps the rules of the free form', () => {
    expect(
      MealPlanAiRequestSchema.safeParse({ ...request, days: ['2026-12-21', '2026-12-21'] }).success,
    ).toBe(false);
    expect(MealPlanAiRequestSchema.safeParse({ ...request, mealsPerDay: 6 }).success).toBe(false);
  });
});

describe('MealPlanAiSliceSchema (AC10: the minimal slice)', () => {
  it('has no field for the name, email, age, weight, allergies or safety flags', () => {
    const fields = Object.keys(MealPlanAiSliceSchema.shape);
    for (const personal of [
      'name',
      'email',
      'age',
      'birthDate',
      'weightKg',
      'allergies',
      'safetyFlags',
      'flags',
    ]) {
      expect(fields).not.toContain(personal);
    }
  });
});

describe('MealPlanAiOutputSchema (AC11)', () => {
  it('is loose: core checks the refs, dates and reasons', () => {
    const output = {
      days: [
        {
          date: 'not a date',
          reason: 'x'.repeat(500),
          meals: [{ mealType: 'lunch', ref: 'unknown' }],
        },
      ],
    };
    expect(MealPlanAiOutputSchema.parse(output)).toEqual(output);
  });

  it('refuses a meal type that does not exist', () => {
    const output = { days: [{ date: '2026-12-21', reason: '', meals: [{ mealType: 'brunch' }] }] };
    expect(MealPlanAiOutputSchema.safeParse(output).success).toBe(false);
  });
});

describe('the reasons and the safety answer', () => {
  it('caps a reason and refuses an empty one', () => {
    const at = (text: string) =>
      MealPlanAiReasonSchema.safeParse({ localDate: '2026-12-21', text }).success;
    expect(at('Platos que repites a menudo')).toBe(true);
    expect(at('')).toBe(false);
    expect(at('a'.repeat(MEAL_PLAN_AI_LIMITS.reasonMax + 1))).toBe(false);
  });

  it('answers a preference with a safety term with a fixed reply, no job (spec 021 D8)', () => {
    expect(
      MealPlanAiSafetyResponseSchema.parse({
        status: 'safety',
        kind: 'support',
        flagsChanged: true,
      }),
    ).toEqual({ status: 'safety', kind: 'support', flagsChanged: true });
  });

  it('has a code for menus that are not offered, and the consent names the AI menu', () => {
    expect(ApiErrorCodeSchema.options).toContain('menus_unavailable');
    expect(CONSENT_VERSION).toBe('2026-12-v20');
  });
});
