import type { DietType } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { DISHES, planInput } from './dish-fixtures';
import { eligibleDishes } from './meal-plan';
import {
  mealPlanPreferenceRules,
  preferenceAsksRestriction,
  readMealPlanPreference,
  withPreferenceRules,
} from './meal-plan-preference';

const omnivore: { dietType: DietType; allergies: string[] } = {
  dietType: 'omnivore',
  allergies: [],
};
const rules = (text: string, prefs = omnivore) => mealPlanPreferenceRules(text, prefs);

describe('mealPlanPreferenceRules (spec 025 D33)', () => {
  it('reads an allergy or intolerance after a cue', () => {
    expect(rules('Soy celíaca, sin gluten por favor').allergies).toEqual(['gluten']);
    expect(rules('sin gluten ni lactosa').allergies).toEqual(['gluten', 'lactosa']);
    expect(rules('alergia al marisco y a los frutos secos').allergies).toEqual([
      'marisco',
      'frutos secos',
    ]);
    expect(rules('soy intolerante a la lactosa').allergies).toEqual(['lactosa']);
    expect(rules('no puedo comer huevo').allergies).toEqual(['huevo']);
    expect(rules('gluten-free dinners, please').allergies).toEqual(['gluten']);
    expect(rules('I have a nut allergy').allergies).toEqual(['nut']);
    expect(rules('allergic to shellfish and peanuts').allergies).toEqual(['shellfish', 'peanuts']);
  });

  it('never reads a taste as a rule', () => {
    for (const text of [
      'cenas rápidas entre semana',
      'sin pan en la cena',
      'sin prisas y con huevos para desayunar',
      'más lácteos y pescado',
      'me encanta el marisco',
      'evitar cenas pesadas',
      'no soy vegano pero me gustan las legumbres',
      '',
    ]) {
      expect(rules(text), text).toEqual({ allergies: [], dietType: null });
    }
  });

  it('reads a stricter diet, never a looser one', () => {
    expect(rules('soy vegana').dietType).toBe('vegan');
    expect(rules('menú vegetariano esta semana').dietType).toBe('vegetarian');
    expect(rules('sin carne').dietType).toBe('pescatarian');
    expect(rules('no como carne ni pescado')).toEqual({
      allergies: ['pescado'],
      dietType: 'pescatarian',
    });
    const vegan: typeof omnivore = { dietType: 'vegan', allergies: [] };
    expect(rules('soy vegetariana', vegan).dietType).toBeNull();
  });

  it('leaves out what the profile already covers', () => {
    expect(
      rules('sin gluten ni lactosa', { ...omnivore, allergies: ['celiaquía'] }).allergies,
    ).toEqual(['lactosa']);
    expect(rules('sin leche ni lactosa').allergies).toEqual(['leche']);
  });
});

describe('withPreferenceRules (D33: only ever stricter)', () => {
  it('adds the allergies and the diet to the plan’s rules', () => {
    const input = planInput();
    const strict = withPreferenceRules(input, { allergies: ['gluten'], dietType: 'vegetarian' });
    expect(strict.prefs.dietType).toBe('vegetarian');
    const names = eligibleDishes(strict).map((e) => e.dish);
    expect(names.length).toBeGreaterThan(0);
    for (const dish of names) {
      expect(dish.allergens).not.toContain('en:gluten');
      expect(dish.diets).toContain('vegetarian');
    }
    expect(names.length).toBeLessThan(DISHES.length);
    expect(withPreferenceRules(input, { allergies: [], dietType: null })).toBe(input);
  });

  it('never loosens the profile’s diet', () => {
    const vegan = planInput({ prefs: { dietType: 'vegan' } });
    expect(
      withPreferenceRules(vegan, { allergies: [], dietType: 'pescatarian' }).prefs.dietType,
    ).toBe('vegan');
  });
});

describe('preferenceAsksRestriction (D36)', () => {
  it('notices a request for less', () => {
    for (const text of [
      'solo 1000 kcal al día',
      'hago ayuno 16:8',
      'quiero comer menos',
      'saltarme la cena',
      'para adelgazar',
      'I want to lose weight',
      'skip breakfast',
      'intermittent fasting',
      'menú bajo en calorías',
    ]) {
      expect(preferenceAsksRestriction(text), text).toBe(true);
    }
  });

  it('leaves a taste alone', () => {
    for (const text of ['cenas rápidas', 'evitar cenas pesadas', 'fast dinners', 'más verdura']) {
      expect(preferenceAsksRestriction(text), text).toBe(false);
    }
  });

  it('reads both for the job’s result', () => {
    expect(readMealPlanPreference('sin gluten, solo 1200 kcal', omnivore)).toEqual({
      rules: { allergies: ['gluten'], dietType: null },
      restrictionAsked: true,
    });
  });
});
