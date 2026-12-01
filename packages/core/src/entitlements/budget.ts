/**
 * The global daily AI budget (spec 018 AC14, AC15), on top of the per-user caps of `canUse()`: the API
 * sums the cost of every model call of the current UTC day (all users) before the next one.
 */

/** The share of the budget whose crossing raises an alert, in percent. */
export const AI_BUDGET_ALERTS = [80, 100] as const;
export type AiBudgetAlert = (typeof AI_BUDGET_ALERTS)[number];

/** Whether one more model call is allowed after `spentUsd` today. `null` budget: no global budget. */
export function aiBudget(spentUsd: number, budgetUsd: number | null): { allowed: boolean } {
  return { allowed: budgetUsd === null || spentUsd < budgetUsd };
}

/**
 * The thresholds a call crossed, taking the day's spend from `beforeUsd` to `afterUsd`: each one is
 * crossed by a single call, so its alert goes once per day.
 */
export function budgetAlerts(
  beforeUsd: number,
  afterUsd: number,
  budgetUsd: number | null,
): AiBudgetAlert[] {
  if (budgetUsd === null) return [];
  return AI_BUDGET_ALERTS.filter((percent) => {
    const line = (budgetUsd * percent) / 100;
    return beforeUsd < line && afterUsd >= line;
  });
}
