import type { CappedFeature, PlanId, PremiumFeature } from '@pt/contracts';
import { canUse } from '@pt/core';
import type { CountAiUsageOptions, Deps } from '../deps';
import { utcDayStart } from '../images';

/** Every user is on the beta plan until E6 adds `entitlements` (spec 014 AC14). */
const planOf = (_userId: string): PlanId => 'beta';

/** The features counted by their `ai_usage` rows; a premium feature counts its jobs (spec 028). */
type StandardFeature = Exclude<CappedFeature, PremiumFeature>;

/**
 * Whether the user may call an AI feature once more today (UTC day): the plan's cap against the
 * `ai_usage` rows of the day, failed calls included (each feature's spec).
 */
export async function withinDailyCap(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  feature: StandardFeature,
): Promise<boolean> {
  return (await dailyCap(deps, userId, feature)).allowed;
}

/** The plan's cap of a feature today and what is left (UTC day). */
export async function dailyCap(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  feature: StandardFeature,
  options?: CountAiUsageOptions,
): Promise<ReturnType<typeof canUse>> {
  const used = await deps.store.countAiUsage(userId, feature, utcDayStart(deps.now()), options);
  return canUse(planOf(userId), feature, used);
}
