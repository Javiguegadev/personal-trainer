/**
 * The mock's AI program (spec 030): the job runs as the API's does, with a rule-based chooser in place
 * of Claude, and its steps follow the clock (`advanceMockMealPlanJob` moves every mock job). A storage
 * key an E2E sets makes it slower or makes it fail.
 */
import type {
  MuscleGroup,
  ProgramAiExercise,
  WorkoutProgramAiOutput,
  WorkoutProgramAiSlice,
} from '@pt/contracts';
import { readMockMealPlanSettings, type MockMealPlanSettings } from './meal-plan-ai';

/** Storage key: `{ "stepMs": 1500, "fail": "ai_unavailable" }`; defaults when unset. */
export const MOCK_WORKOUT_PROGRAM_KEY = 'pt.mock-workout-program.v1';

export type MockWorkoutProgramSettings = MockMealPlanSettings;

export const readMockWorkoutProgramSettings = readMockMealPlanSettings;

const FULL_BODY: MuscleGroup[][] = [
  ['quads', 'glutes'],
  ['chest'],
  ['back'],
  ['hamstrings', 'glutes'],
  ['shoulders'],
  ['core'],
];
const UPPER: MuscleGroup[][] = [['chest'], ['back'], ['shoulders'], ['biceps'], ['triceps']];
const LOWER: MuscleGroup[][] = [['quads'], ['hamstrings'], ['glutes'], ['calves'], ['core']];

/** For each muscle group, the `offset`-th exercise that works it, not picked yet. */
function pick(
  exercises: readonly ProgramAiExercise[],
  groups: readonly MuscleGroup[][],
  offset: number,
): ProgramAiExercise[] {
  const picked: ProgramAiExercise[] = [];
  for (const muscles of groups) {
    const options = exercises.filter(
      (e) => e.primaryMuscles.some((m) => muscles.includes(m)) && !picked.includes(e),
    );
    const choice = options[offset % Math.max(options.length, 1)];
    if (choice) picked.push(choice);
  }
  return picked;
}

/**
 * The rule-based chooser: two sessions, full body for up to 3 gym days and upper and lower from 4,
 * from the exercises the slice allows, within its bounds; the fixed gym days in turn (core spreads the
 * days the model chooses); a summary with a passage of `guidelines-v2`.
 */
export function mockWorkoutProgramAnswer(slice: WorkoutProgramAiSlice): WorkoutProgramAiOutput {
  const es = slice.locale === 'es';
  const days = slice.gym.days.length + slice.gym.chooseDays;
  const split = days >= 4 ? [UPPER, LOWER] : [FULL_BODY, FULL_BODY];
  const names =
    days >= 4
      ? es
        ? ['Torso', 'Pierna']
        : ['Upper body', 'Lower body']
      : es
        ? ['Cuerpo completo A', 'Cuerpo completo B']
        : ['Full body A', 'Full body B'];
  const sets = Math.min(3, slice.limits.setsMax);
  const repsMin = Math.max(8, slice.limits.repsMin);
  const sessions = split.slice(0, slice.sessionsMax).map((groups, index) => ({
    name: names[index] ?? names[0]!,
    reason: es
      ? slice.preference
        ? 'Pensada con lo que pediste'
        : 'Trabaja los grupos musculares grandes'
      : slice.preference
        ? 'Built with what you asked for'
        : 'Works the large muscle groups',
    exercises: pick(slice.exercises, groups, days >= 4 ? 0 : index).map((e) => {
      const timed = e.tracking === 'duration';
      return {
        key: e.key,
        sets,
        repsMin: timed ? null : repsMin,
        repsMax: timed ? null : repsMin + 4,
        durationS: timed ? 40 : null,
        restS: 90,
      };
    }),
  }));
  return {
    name: es ? 'Programa con IA' : 'AI program',
    summary: es
      ? 'Cada músculo trabaja 2 días por semana [g-frequency-01].'
      : 'Each muscle works 2 days a week [g-frequency-01].',
    cited: ['g-frequency-01'],
    sessions,
    schedule: slice.gym.days.map((d, i) => ({
      weekday: d.weekday,
      session: (i % sessions.length) + 1,
    })),
  };
}
