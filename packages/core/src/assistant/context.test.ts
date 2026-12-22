import { AssistantContextSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  FOOTBALL,
  GYM_MWF,
  PROGRAM,
  SESSION_A,
  plannedActivity,
  plannedSession,
  uuid,
  workout,
} from '../plan/test-fixtures';
import { numbersInValue } from './numbers';
import { assistantLimits, assistantWeight, todayTraining } from './context';
import { TODAY, context, contextInput, profile } from './test-fixtures';

describe('assistantContext (AC5, AC20)', () => {
  it('builds a slice the contract accepts', () => {
    const slice = context();
    expect(AssistantContextSchema.parse(slice)).toEqual(slice);
    expect(slice.version).toBe('assistant-v2');
    expect(slice.today).toBe(TODAY);
  });

  it('holds the profile the answers need', () => {
    const { profile: p } = context();
    expect(p).toMatchObject({
      sex: 'male',
      ageYears: 30,
      heightCm: 178,
      weight: { value: 80, unit: 'kg' },
      goalRequested: 'lose',
      goalApplied: 'lose',
      trainingFocus: 'general_fitness',
      jobActivity: 'sedentary',
      dietType: 'omnivore',
      allergies: ['cacahuete'],
      hasInjuries: true,
      limits: [],
    });
    expect(p.activities.map((a) => [a.kind, a.intensity, a.weekdays])).toEqual([
      ['strength', 'moderate', [1, 3, 5]],
      ['sport', 'hard', [4, 7]],
    ]);
  });

  it('carries the confirmed memories, none about food with the numbers hidden (spec 032)', () => {
    const memories = [
      { category: 'food' as const, text: 'Le gusta el picante' },
      { category: 'training' as const, text: 'Prefiere mancuernas' },
    ];
    expect(context().memories).toEqual([]);
    expect(context({ memories }).memories).toEqual(memories);
    const hidden = context({ memories, profile: profile({ safetyFlags: ['ed_soft_stop'] }) });
    expect(hidden.memories).toEqual([memories[1]]);
  });

  it('leaves out the name, email, birth date and injury text (AC20)', () => {
    const json = JSON.stringify(context());
    expect(json).not.toContain('Rodilla');
    expect(json).not.toContain('1996-01-01');
    expect(json).not.toMatch(/email|birthDate|injuries|onboarding/);
  });

  it('carries the targets and how they are computed', () => {
    const input = contextInput();
    const { targets } = context();
    expect(targets).toMatchObject({
      kcal: input.targets!.kcal,
      proteinG: input.targets!.proteinG,
      clampedReason: null,
    });
    expect(targets?.breakdown).toMatchObject({
      bmrKcal: input.breakdown!.bmrKcal,
      tdeeKcal: input.breakdown!.tdeeKcal,
      goalAdjustmentKcal: input.breakdown!.goalAdjustmentKcal,
      proteinGPerKg: 1.8,
      referenceWeight: { value: 80, unit: 'kg' },
      carbsMinGPerKg: null,
    });
  });

  it("sums today's food, rounded", () => {
    expect(context().todayFood).toEqual({
      mealsLogged: 2,
      totals: { kcal: 670, proteinG: 31, carbsG: 107, fatG: 12, fiberG: 1 },
    });
  });

  it("states today's session, the check-in and what readiness removes", () => {
    const { session } = context();
    expect(session.planned).toEqual([
      { kind: 'routine_session', name: 'Rutina B', minutes: null, exercises: 4, sets: 13 },
    ]);
    expect(session.checkin).toEqual({ sleepMinutes: 330, stress: 'high' });
    expect(session.readiness).toEqual({
      level: 'low',
      reasons: ['short_sleep', 'below_usual_sleep', 'high_stress'],
      setsCut: true,
      exerciseCut: false,
    });
  });

  it("names today's logged workouts", () => {
    const { session } = context({
      workouts: [
        { name: null, activity: 'running', kind: 'cardio', minutes: 30 },
        { name: 'Rutina A', activity: null, kind: 'gym', minutes: 55 },
      ],
    });
    expect(session.done).toEqual([
      { name: 'running', minutes: 30 },
      { name: 'Rutina A', minutes: 55 },
    ]);
  });

  it('carries the last review and the weight trend in the user units', () => {
    const slice = context();
    expect(slice.review).toMatchObject({
      weekStart: '2026-11-16',
      status: 'proposed',
      reasons: ['slow_loss'],
      proposal: { kcalDelta: -100, fromKcal: 2070, toKcal: 1970 },
      summary: {
        averageKcal: 2104,
        weightAverage: { value: 79.8, unit: 'kg' },
        weightRatePerWeek: { value: -0.1, unit: 'kg' },
        workoutMinutes: 175,
      },
    });
    expect(slice.weightTrend?.average.unit).toBe('kg');
    expect(slice.weightTrend?.average.value).toBeCloseTo(80.15, 0);
    expect(slice.weightTrend?.changePerWeek?.value).toBeLessThan(0);
  });

  it('quotes weights in pounds for imperial users, as the app shows them', () => {
    const slice = context({ profile: profile({ units: 'imperial' }) });
    expect(slice.units).toBe('imperial');
    expect(slice.profile.weight).toEqual({ value: 176.4, unit: 'lb' });
    expect(slice.targets?.breakdown?.referenceWeight).toEqual({ value: 176.4, unit: 'lb' });
    expect(slice.review?.summary.weightAverage).toEqual({ value: 176, unit: 'lb' });
  });

  it('has no energy, macro or weight number with ed_soft_stop (AC14)', () => {
    const p = profile({ safetyFlags: ['ed_soft_stop'], goal: 'maintain' });
    const input = contextInput({ profile: p });
    const slice = context({ profile: p });
    expect(slice.profile.limits).toContain('numbers_hidden');
    expect(slice.profile.weight).toBeNull();
    // The wish to lose weight is not discussed: only the applied goal.
    expect(slice.profile.goalRequested).toBe('maintain');
    expect(slice.targets).toBeNull();
    expect(slice.todayFood).toEqual({ mealsLogged: 2, totals: null });
    expect(slice.review).toBeNull();
    expect(slice.weightTrend).toBeNull();
    const numbers = numbersInValue(slice);
    expect(numbers).not.toContain(input.targets!.kcal);
    expect(numbers).not.toContain(670);
  });

  it('has no targets, review or trend with pregnancy (AC14)', () => {
    const p = profile({ safetyFlags: ['pregnancy'], goal: 'maintain' });
    const slice = context({ profile: p, targets: null, breakdown: null });
    expect(slice.profile.limits).toEqual(['pregnancy']);
    expect(slice.profile.weight).not.toBeNull();
    expect(slice.targets).toBeNull();
    expect(slice.review).toBeNull();
    expect(slice.weightTrend).toBeNull();
  });

  it('states the applied goal of a minor', () => {
    const p = profile({
      birthDate: '2009-06-01',
      safetyFlags: ['teen_limited'],
      requestedGoal: 'lose',
      goal: 'maintain',
    });
    const slice = context({ profile: p });
    expect(slice.profile).toMatchObject({
      ageYears: 17,
      goalRequested: 'lose',
      goalApplied: 'maintain',
      limits: ['minor'],
    });
  });
});

describe('assistantLimits', () => {
  it('maps the safety flags to the limits the answers keep', () => {
    expect(assistantLimits(['low_target_bmi', 'injury'])).toEqual(['low_bmi']);
    expect(assistantLimits(['medical_condition', 'high_training_load'])).toEqual([
      'medical_condition',
      'high_training_load',
    ]);
    expect(assistantLimits([], { clampedReason: 'calorie_floor' })).toEqual(['calorie_floor']);
    expect(assistantLimits([], { clampedReason: 'activity_ceiling' })).toEqual([]);
  });
});

describe('assistantWeight', () => {
  it('rounds to one decimal in the user units', () => {
    expect(assistantWeight(79.84, 'metric')).toEqual({ value: 79.8, unit: 'kg' });
    expect(assistantWeight(80, 'imperial')).toEqual({ value: 176.4, unit: 'lb' });
  });
});

describe('todayTraining (spec 010 AC17, spec 013 AC15)', () => {
  const base = { today: TODAY, program: PROGRAM, planned: [] };

  it('names the routine session due today and keeps the readiness plan', () => {
    const { items, readinessPlan } = todayTraining({
      ...base,
      activities: [GYM_MWF, FOOTBALL],
      workouts: [workout()],
    });
    expect(items).toEqual([
      { kind: 'routine_session', name: 'Rutina B', minutes: null, exercises: 4, sets: 13 },
    ]);
    expect(readinessPlan).toEqual({
      session: { exercises: [{ sets: 4 }, { sets: 3 }, { sets: 3 }, { sets: 3 }] },
      activities: [{ isMatch: false }],
    });
  });

  it("lists the weekday's activities, with the match", () => {
    const { items, readinessPlan } = todayTraining({
      ...base,
      today: '2026-11-29',
      activities: [GYM_MWF, FOOTBALL],
      workouts: [],
    });
    expect(items).toEqual([
      { kind: 'activity', name: 'Fútbol', minutes: 90, exercises: null, sets: null },
    ]);
    expect(readinessPlan).toEqual({ session: null, activities: [{ isMatch: true }] });
  });

  it('counts a gym activity without days when there is no routine', () => {
    const { items, readinessPlan } = todayTraining({
      ...base,
      program: null,
      activities: [{ ...GYM_MWF, days: [] }],
      workouts: [],
    });
    expect(items).toEqual([
      { kind: 'activity', name: 'strength', minutes: 60, exercises: null, sets: null },
    ]);
    expect(readinessPlan).toEqual({ session: null, activities: [{ isMatch: false }] });
  });

  it("uses today's pending planned sessions instead of the rotation", () => {
    const done = plannedActivity({ id: uuid(351), name: 'Pádel', startMinute: 600 });
    const { items, readinessPlan } = todayTraining({
      ...base,
      activities: [GYM_MWF, FOOTBALL],
      workouts: [workout({ id: uuid(401), localDate: TODAY, plannedWorkoutId: done.id })],
      planned: [plannedActivity(), done, plannedSession()],
    });
    expect(items).toEqual([
      { kind: 'routine_session', name: SESSION_A.name, minutes: 60, exercises: 5, sets: 14 },
      { kind: 'activity', name: 'Fútbol', minutes: 90, exercises: null, sets: null },
    ]);
    expect(readinessPlan.session?.exercises).toHaveLength(5);
    expect(readinessPlan.activities).toEqual([{ isMatch: false }]);
  });

  it('caps the slice at 4 planned and 4 done items', () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      plannedActivity({ id: uuid(360 + i), name: `Actividad ${i}`, startMinute: 600 + i }),
    );
    const training = todayTraining({ ...base, activities: [], workouts: [], planned: many });
    expect(training.items).toHaveLength(6);
    const slice = context({
      training,
      workouts: Array.from({ length: 6 }, () => ({
        name: 'Paseo',
        activity: null,
        kind: 'cardio' as const,
        minutes: 20,
      })),
    });
    expect(slice.session.planned).toHaveLength(4);
    expect(slice.session.done).toHaveLength(4);
  });
});
