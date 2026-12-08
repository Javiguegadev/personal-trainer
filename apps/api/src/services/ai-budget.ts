import { AiUnavailableError, FEATURES, type AiFeature } from '@pt/ai';
import { aiBudget, budgetAlerts } from '@pt/core';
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
    const spent = await deps.store.sumAiCost(utcDayStart(deps.now()));
    if (!aiBudget(spent, deps.aiDailyBudgetUsd).allowed) {
      throw new AiBudgetRefusal(feature(...args));
    }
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
    wordFeedback: guard(deps, deps.wordFeedback, () => 'daily_feedback'),
    readWorkout: guard(deps, deps.readWorkout, () => 'workout_text'),
    askAssistant: guard(deps, deps.askAssistant, () => 'assistant'),
    readVoiceCommand: guard(deps, deps.readVoiceCommand, () => 'voice_command'),
    streamAssistant: guard(deps, deps.streamAssistant, () => 'assistant'),
  };
}

/**
 * Records a model call in `ai_usage`, then warns once per threshold and UTC day when the call took the
 * day's spend past 80 % or 100 % of the budget (AC15; the fingerprint carries the date).
 */
export async function recordAiCall(
  deps: BudgetDeps & Pick<Deps, 'monitor'>,
  userId: string,
  usage: AiUsageRecord,
): Promise<void> {
  const at = deps.now();
  await deps.store.recordAiUsage(userId, usage, at);
  const budget = deps.aiDailyBudgetUsd;
  if (budget === null || usage.costUsd <= 0) return;

  // Read after the insert: of two calls at once, only the one whose row crossed the line warns.
  const after = await deps.store.sumAiCost(utcDayStart(at));
  const alerts = budgetAlerts(after - usage.costUsd, after, budget);
  if (alerts.length === 0) return;
  const day = at.toISOString().slice(0, 10);
  for (const percent of alerts) {
    deps.monitor.warning(
      `AI daily budget at ${percent} %: ${after.toFixed(2)} of ${budget} USD (${day})`,
      ['ai-budget', String(percent), day],
    );
  }
  await deps.monitor.flush();
}

/** Records a failed model call, except one the budget refused: it never reached the model (AC14). */
export async function recordAiFailure(
  deps: BudgetDeps & Pick<Deps, 'monitor'>,
  userId: string,
  failure: AiUnavailableError,
): Promise<void> {
  if (failure instanceof AiBudgetRefusal) return;
  await recordAiCall(deps, userId, failure.usage);
}
