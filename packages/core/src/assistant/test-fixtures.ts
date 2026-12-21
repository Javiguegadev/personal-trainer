/**
 * Shared fixtures for the assistant tests (spec 015). Not exported from the package: only `*.test.ts`
 * files import it.
 */
import { EMPTY_WEEK, type Profile, type WeeklyReview } from '@pt/contracts';
import { FOOTBALL, GYM_MWF, PROGRAM, TODAY, loggedItem, workout } from '../plan/test-fixtures';
import { evaluateStoredProfile } from '../profile/evaluate';
import { addDays } from '../dates';
import type { WeightPoint } from '../weight/trend';
import { assistantContext, todayTraining, type AssistantContextInput } from './context';

export { TODAY };

export function profile(over: Partial<Profile> = {}): Profile {
  return {
    sex: 'male',
    birthDate: '1996-01-01',
    heightCm: 178,
    weightKg: 80,
    targetWeightKg: null,
    jobActivity: 'sedentary',
    plannedActivities: [GYM_MWF, FOOTBALL],
    requestedGoal: 'lose',
    goal: 'lose',
    trainingFocus: 'general_fitness',
    safetyFlags: [],
    injuries: 'Rodilla derecha operada',
    units: 'metric',
    locale: 'es',
    onboardingCompletedAt: '2026-10-01T10:00:00.000Z',
    week: EMPTY_WEEK,
    trainingExperience: null,
    equipmentAccess: null,
    injuryAreas: [],
    energyCalibrationKcal: 0,
    ...over,
  };
}

export const REVIEW: Pick<
  WeeklyReview,
  'weekStart' | 'status' | 'reasons' | 'proposal' | 'summary'
> = {
  weekStart: '2026-11-16',
  status: 'proposed',
  reasons: ['slow_loss'],
  proposal: { kcalDelta: -100, fromKcal: 2070, toKcal: 1970 },
  summary: {
    daysLogged: 7,
    foodDays: 6,
    averageKcal: 2104,
    targetKcal: 2070,
    weightAverageKg: 79.84,
    weightRateKgPerWeek: -0.06,
    weightRatePerWeek: -0.0008,
    workouts: 3,
    workoutMinutes: 175,
    checkinDays: 5,
    poorSleepDays: 1,
    highStressDays: 0,
  },
};

/** A weigh-in every day of the last 14, 0.05 kg lighter each day. */
export const WEIGHTS: WeightPoint[] = Array.from({ length: 14 }, (_, i) => ({
  localDate: addDays(TODAY, -i),
  weightKg: Math.round((80 + i * 0.05) * 100) / 100,
}));

/** The full input for `assistantContext`; `over.profile` also drives the targets. */
export function contextInput(over: Partial<AssistantContextInput> = {}): AssistantContextInput {
  const p = over.profile ?? profile();
  const evaluation = evaluateStoredProfile(
    { ...p, jobActivity: p.jobActivity ?? 'sedentary' },
    p.weightKg,
    TODAY,
  );
  if (evaluation.kind !== 'ok') throw new Error('fixture profile must not be blocked');
  return {
    today: TODAY,
    locale: 'es',
    profile: p,
    dietaryPrefs: {
      dietType: 'omnivore',
      allergies: ['cacahuete'],
      dislikes: [],
      restrictions: [],
    },
    targets: evaluation.targets,
    breakdown: evaluation.breakdown,
    mealItems: [
      loggedItem(),
      loggedItem({
        mealType: 'breakfast',
        nutrients: { kcal: 410.4, proteinG: 25.2, carbsG: 50.6, fatG: 11.1, fiberG: null },
      }),
    ],
    // Wednesday: the gym is due and the rotation is on session B after Monday's A.
    training: todayTraining({
      today: TODAY,
      activities: [GYM_MWF, FOOTBALL],
      program: PROGRAM,
      workouts: [workout()],
      planned: [],
    }),
    workouts: [],
    checkin: { sleepMinutes: 330, stress: 'high' },
    usualSleepMinutes: 450,
    review: REVIEW,
    weights: WEIGHTS,
    ...over,
  };
}

export const context = (over: Partial<AssistantContextInput> = {}) =>
  assistantContext(contextInput(over));
