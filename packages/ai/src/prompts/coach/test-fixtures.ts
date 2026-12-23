import { AssistantContextSchema } from '@pt/contracts';
import type { CoachAskInput } from './index';

/** A question of an adult without limits, for the tests of the coach. */
export const INPUT: CoachAskInput = {
  context: AssistantContextSchema.parse({
    version: 'assistant-v2',
    locale: 'es',
    units: 'metric',
    today: '2026-12-23',
    profile: {
      sex: 'female',
      ageYears: 34,
      heightCm: 165,
      weight: { value: 62, unit: 'kg' },
      goalRequested: 'maintain',
      goalApplied: 'maintain',
      trainingFocus: 'general_fitness',
      jobActivity: 'sedentary',
      activities: [],
      dietType: 'omnivore',
      allergies: [],
      dislikes: [],
      hasInjuries: false,
      limits: [],
    },
    targets: null,
    todayFood: { mealsLogged: 0, totals: null },
    session: {
      planned: [],
      done: [],
      checkin: null,
      readiness: { level: 'unknown', reasons: [], setsCut: false, exerciseCut: false },
    },
    review: null,
    weightTrend: null,
    memories: [],
  }),
  history: [],
  topic: null,
  question: '¿He mejorado en sentadilla?',
  screens: { menu: true, program: true, adaptation: true, linkedTrainer: false },
};
