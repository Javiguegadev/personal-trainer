/**
 * The mock's AI menu (spec 025 part c): the job runs as the API's does, with a rule-based chooser in
 * place of Claude, and its steps follow the clock so the app's wait shows them ("Leyendo tu semana",
 * "Eligiendo platos", "Comprobando"). A storage key an E2E sets makes it slower or makes it fail.
 */
import {
  AiJobFailureSchema,
  type AiJobFailure,
  type AiJobStep,
  type MealPlanAiOutput,
  type MealPlanAiSlice,
} from '@pt/contracts';
import type { MockAiJob } from './ai-jobs';

export type { MockAiJobOutcome as MockMealPlanOutcome } from './ai-jobs';

/** Storage key: `{ "stepMs": 1500, "fail": "ai_unavailable" }`; defaults when unset. */
export const MOCK_MEAL_PLAN_KEY = 'pt.mock-meal-plan.v1';

export interface MockMealPlanSettings {
  /** How long each step lasts. */
  stepMs: number;
  /** The job's failure instead of a result. */
  fail: AiJobFailure | null;
}

export const MOCK_MEAL_PLAN_DEFAULTS: MockMealPlanSettings = { stepMs: 1500, fail: null };

export function readMockMealPlanSettings(raw: string | null | undefined): MockMealPlanSettings {
  try {
    if (!raw) return MOCK_MEAL_PLAN_DEFAULTS;
    const parsed = JSON.parse(raw) as { stepMs?: unknown; fail?: unknown };
    const stepMs =
      typeof parsed.stepMs === 'number' && parsed.stepMs >= 0
        ? parsed.stepMs
        : MOCK_MEAL_PLAN_DEFAULTS.stepMs;
    const fail = AiJobFailureSchema.safeParse(parsed.fail);
    return { stepMs, fail: fail.success ? fail.data : null };
  } catch {
    return MOCK_MEAL_PLAN_DEFAULTS;
  }
}

/**
 * The rule-based chooser: for each meal of each day, the dishes of that meal in turn (a different one
 * each day and each meal), the preferred version when the dish has it; a reason in the locale.
 */
export function mockMealPlanAnswer(slice: MealPlanAiSlice): MealPlanAiOutput {
  const reason =
    slice.locale === 'en'
      ? slice.preference
        ? 'Chosen with your preference in mind'
        : 'A varied mix with what you usually eat'
      : slice.preference
        ? 'Elegido pensando en lo que pediste'
        : 'Platos variados con lo que sueles comer';
  const letter = { balanced: 'b', high_protein: 'p', light: 'l', energy: 'e' }[
    slice.preferredVariant
  ];
  return {
    days: slice.days.map((day, d) => ({
      date: day.date,
      reason,
      meals: day.meals.flatMap((meal, m) => {
        const options = slice.dishes.filter((dish) => dish.mealTypes.includes(meal.mealType));
        const dish = options[(d + m) % Math.max(options.length, 1)];
        if (!dish) return [];
        const variant =
          dish.variants.find((v) => v.ref === `${dish.ref}${letter}`) ?? dish.variants[0];
        return variant ? [{ mealType: meal.mealType, ref: variant.ref }] : [];
      }),
    })),
  };
}

const STEPS: readonly AiJobStep[] = ['reading', 'choosing', 'checking'];

/**
 * Moves a running AI menu job on by the clock: one step every `stepMs`, then its outcome. A cancelled
 * or finished job stays as it is.
 */
export function advanceMockMealPlanJob(stored: MockAiJob, now: Date): void {
  if (stored.status !== 'running' || !stored.outcome) return;
  const stepMs = stored.stepMs ?? MOCK_MEAL_PLAN_DEFAULTS.stepMs;
  const elapsed = now.getTime() - new Date(stored.startedAt).getTime();
  const index = stepMs > 0 ? Math.floor(elapsed / stepMs) : STEPS.length;
  if (index < STEPS.length) {
    stored.step = STEPS[index] ?? 'reading';
    return;
  }
  const finishedAt = new Date(
    new Date(stored.startedAt).getTime() + stepMs * STEPS.length,
  ).toISOString();
  if ('result' in stored.outcome) {
    Object.assign(stored, {
      status: 'succeeded',
      step: null,
      result: stored.outcome.result,
      failure: null,
      finishedAt,
    });
  } else {
    Object.assign(stored, {
      status: 'failed',
      step: null,
      result: null,
      failure: stored.outcome.failure,
      finishedAt,
    });
  }
}
