/**
 * The mock's explanation of the weekly training proposal (spec 031): the job runs as the API's does,
 * with fixed texts in place of Claude. A storage key an E2E sets makes it slower or makes it fail.
 */
import type {
  ExportedTrainingAdaptation,
  ProgramSession,
  TrainingAdaptationAiOutput,
  TrainingAdaptationAiSlice,
} from '@pt/contracts';
import { readMockMealPlanSettings } from './meal-plan-ai';

/** Storage key: `{ "stepMs": 1500, "fail": "ai_unavailable" }`; defaults when unset. */
export const MOCK_ADAPTATION_KEY = 'pt.mock-training-adaptation.v1';

export const readMockAdaptationSettings = readMockMealPlanSettings;

/** A stored proposal, with what "Deshacer" needs (never exported). */
export interface MockTrainingAdaptation extends ExportedTrainingAdaptation {
  before: { sessions: ProgramSession[]; appliedAt: string } | null;
}

const REASONS = {
  es: {
    raise_weight: 'Has llegado arriba del rango en todas las series: toca un paso más de carga.',
    raise_reps: 'El siguiente salto de carga es grande: primero, más repeticiones.',
    raise_time: 'Has aguantado el tiempo en todas las series.',
    lower_weight: 'Con un poco menos de carga completarás el rango.',
    swap: 'Trabaja los mismos músculos de otra forma.',
    deload: 'El registro muestra varias sesiones duras seguidas.',
  },
  en: {
    raise_weight: 'You reached the top of the range in every set: one step more of load.',
    raise_reps: 'The next step of load is a big one: more reps come first.',
    raise_time: 'You held the time in every set.',
    lower_weight: 'A bit less load lets you finish the range.',
    swap: 'It works the same muscles in another way.',
    deload: 'The log shows several hard sessions in a row.',
  },
} as const;

/** One reason per change, the first candidate of each swap and a summary with its passage. */
export function mockAdaptationAnswer(slice: TrainingAdaptationAiSlice): TrainingAdaptationAiOutput {
  const deload = slice.changes.some((c) => c.kind === 'deload');
  const summary = {
    es: deload
      ? 'Una semana más suave ayuda a recuperar antes de seguir [g-deload-01].'
      : 'Los cambios siguen lo que has registrado: la carga se mueve poco a poco [g-resistance-05].',
    en: deload
      ? 'A lighter week helps you recover before going on [g-deload-01].'
      : 'The changes follow your log: the load moves little by little [g-resistance-05].',
  }[slice.locale];
  const taken = new Set<string>();
  return {
    summary,
    cited: [deload ? 'g-deload-01' : 'g-resistance-05'],
    reasons: slice.changes.map((c) => ({ ref: c.ref, text: REASONS[slice.locale][c.kind] })),
    swaps: slice.changes
      .filter((c) => c.kind === 'swap')
      .map((c) => {
        const key = c.candidates.find((x) => !taken.has(x.key))?.key ?? null;
        if (key) taken.add(key);
        return { ref: c.ref, key };
      }),
  };
}
