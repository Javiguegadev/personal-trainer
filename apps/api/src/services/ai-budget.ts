import { AiUnavailableError, FEATURES, type AiFeature } from '@pt/ai';
import { aiBudget, budgetAlerts, isPremiumFeature, type AiBudgetTier } from '@pt/core';
import type { AiUsageRecord, Deps } from '../deps';
import { utcDayStart } from '../images';

/**
 * A model call the global daily budget refused before it was made (spec 018 AC14). It is an
 * `AiUnavailableError`, so every feature falls back as it does when the model fails; but it records no
 * `ai_usage` row and does not count against the user's daily cap (`recordAiFailure`).
 */
export class AiBudgetRefusal extends AiUnavailableError {
  constructor(feature: AiFeature) {
    super(
      'error',
      {
        feature,
        model: FEATURES[feature].model,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
        status: 'error',
      },
      'The daily AI budget is spent',
    );
    this.name = 'AiBudgetRefusal';
  }
}

type BudgetDeps = Pick<Deps, 'store' | 'now' | 'aiDailyBudgetUsd'>;

/** A premium feature stops at its share of the budget (spec 028 AC13, D1: from the contracts). */
const tierOf = (feature: string): AiBudgetTier =>
  isPremiumFeature(feature) ? 'premium' : 'standard';

/** Whether the day's spend still leaves room for a call of this tier. */
export async function budgetAllows(deps: BudgetDeps, tier: AiBudgetTier): Promise<boolean> {
  if (deps.aiDailyBudgetUsd === null) return true;
  const spent = await deps.store.sumAiCost(utcDayStart(deps.now()));
  return aiBudget(spent, deps.aiDailyBudgetUsd, tier).allowed;
}

/**
 * Asks the budget before the call: the day's spend of every user is summed on each call (no cache, so
 * several serverless instances agree).
 */
function guard<A extends unknown[], R>(
  deps: BudgetDeps,
  call: (...args: A) => Promise<R>,
  feature: (...args: A) => AiFeature,
): (...args: A) => Promise<R> {
  return async (...args) => {
    const name = feature(...args);
    if (!(await budgetAllows(deps, tierOf(name)))) throw new AiBudgetRefusal(name);
    return call(...args);
  };
}

/**
 * The same dependencies with every model call behind the global daily budget (AC14). The safety
 * replies of the assistant never call the model, so the budget never stops them. Without a budget
 * (dev) nothing changes.
 */
export function withAiBudget(deps: Deps): Deps {
  if (deps.aiDailyBudgetUsd === null) return deps;
  return {
    ...deps,
    readLabel: guard(deps, deps.readLabel, () => 'label_scan'),
    readMeal: guard(deps, deps.readMeal, (input) =>
      input.kind === 'photo' ? 'meal_photo' : 'meal_text',
    ),
    readMealCorrection: guard(deps, deps.readMealCorrection, () => 'meal_correction'),
    wordFeedback: guard(deps, deps.wordFeedback, () => 'daily_feedback'),
    readWorkout: guard(deps, deps.readWorkout, () => 'workout_text'),
    askAssistant: guard(deps, deps.askAssistant, () => 'assistant'),
    readVoiceCommand: guard(deps, deps.readVoiceCommand, () => 'voice_command'),
    chooseMealPlan: guard(deps, deps.chooseMealPlan, () => 'meal_plan'),
    chooseWorkoutProgram: guard(deps, deps.chooseWorkoutProgram, () => 'workout_program'),
    explainTrainingAdaptation: guard(
      deps,
      deps.explainTrainingAdaptation,
      () => 'training_adaptation',
    ),
    wordInsights: guard(deps, deps.wordInsights, () => 'weekly_insights'),
    findMemories: guard(deps, deps.findMemories, () => 'memory'),
    streamAssistant: guard(deps, deps.streamAssistant, () => 'assistant'),
    streamCoach: guard(deps, deps.streamCoach, () => 'coach'),
  };
}

/**
 * Records a model call in `ai_usage` (with its AI job, spec 028 AC6), then warns once per threshold and
 * UTC day when the call took the day's spend past 75 % (premium AI paused, spec 028 AC13), 80 % or
 * 100 % of the budget (AC15; the fingerprint carries the date).
 */
export async function recordAiCall(
  deps: BudgetDeps & Pick<Deps, 'monitor'>,
  userId: string,
  usage: AiUsageRecord,
  jobId?: string,
): Promise<void> {
  const at = deps.now();
  await deps.store.recordAiUsage(userId, usage, at, jobId);
  const budget = deps.aiDailyBudgetUsd;
  if (budget === null || usage.costUsd <= 0) return;

  // Read after the insert: of two calls at once, only the one whose row crossed the line warns.
  const after = await deps.store.sumAiCost(utcDayStart(at));
  const alerts = budgetAlerts(after - usage.costUsd, after, budget);
  if (alerts.length === 0) return;
  const day = at.toISOString().slice(0, 10);
  for (const percent of alerts) {
    const paused = percent === 75 ? ', premium AI paused' : '';
    deps.monitor.warning(
      `AI daily budget at ${percent} %${paused}: ${after.toFixed(2)} of ${budget} USD (${day})`,
      ['ai-budget', String(percent), day],
    );
  }
  await deps.monitor.flush();
}

/** The statuses that pass by themselves: a time-out, a conflict and the rate limit. */
const PASSING_STATUSES = new Set([408, 409, 429]);

/**
 * Whether Anthropic refused the request itself (a revoked key, no credit, a spend limit, a bad request):
 * every call fails until someone acts.
 */
const needsAction = (status: number | null): status is number =>
  status !== null && status >= 400 && status < 500 && !PASSING_STATUSES.has(status);

/**
 * Records a failed model call, except one the budget refused: it never reached the model (AC14). The
 * reason goes to the logs, and a refusal by Anthropic also warns, one issue per status and UTC day.
 */
export async function recordAiFailure(
  deps: BudgetDeps & Pick<Deps, 'monitor'>,
  userId: string,
  failure: AiUnavailableError,
  jobId?: string,
): Promise<void> {
  if (failure instanceof AiBudgetRefusal) return;
  console.warn(`AI call failed (${failure.status}): ${failure.message}`);
  if (needsAction(failure.apiStatus)) {
    const day = deps.now().toISOString().slice(0, 10);
    deps.monitor.warning(`AI calls refused by Anthropic: ${failure.message}`, [
      'ai-refused',
      String(failure.apiStatus),
      day,
    ]);
    await deps.monitor.flush();
  }
  await recordAiCall(deps, userId, failure.usage, jobId);
}
