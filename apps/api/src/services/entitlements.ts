import {
  CappedFeatureSchema,
  type CappedFeature,
  type EntitlementsResponse,
  type FeatureAllowance,
  type PlanId,
  type PremiumFeature,
  type PremiumJobFeature,
} from '@pt/contracts';
import {
  canUse,
  isPremiumFeature,
  isPremiumJobFeature,
  isPremiumPlan,
  MEAL_PLAN_MODES,
  planFor,
} from '@pt/core';
import type { AuthUser, CountAiUsageOptions, Deps } from '../deps';
import { utcDayStart } from '../images';

/**
 * The standard features' caps are the same on every beta plan (spec 028 AC9), so their routes count
 * against `beta` without reading the invite list.
 */
const STANDARD_PLAN: PlanId = 'beta';

/** The features counted by their `ai_usage` rows; the others count their jobs (spec 028). */
type UsageFeature = Exclude<CappedFeature, PremiumJobFeature>;

/** The premium ones among them: the coach (spec 033 AC5) and the weekly insights (spec 035). */
type PremiumUsageFeature = Extract<UsageFeature, PremiumFeature>;

/** Those with the same cap on every plan. */
type StandardFeature = Exclude<UsageFeature, PremiumUsageFeature>;

/** How each feature counts its day: the assistant and the coach count only their answers. */
const COUNT_OPTIONS: Partial<Record<UsageFeature, CountAiUsageOptions>> = {
  assistant: { answeredOnly: true },
  coach: { answeredOnly: true },
};

/**
 * The user's plan (spec 028 AC8): the lab mark of the invite list and `PREMIUM_AI_ACCESS`. Emails are
 * stored in lower case. Every account is on a beta plan until E6 adds `entitlements`.
 */
export async function planOf(
  deps: Pick<Deps, 'store' | 'premiumAiAccess'>,
  user: AuthUser,
): Promise<PlanId> {
  const email = user.email?.toLowerCase();
  const lab =
    deps.premiumAiAccess !== 'off' && email ? await deps.store.isLabAccount(email) : false;
  return planFor({ lab, access: deps.premiumAiAccess });
}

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

/** The plan's cap of a standard feature today and what is left (UTC day). */
export async function dailyCap(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  feature: StandardFeature,
  options: CountAiUsageOptions | undefined = COUNT_OPTIONS[feature],
): Promise<ReturnType<typeof canUse>> {
  const used = await deps.store.countAiUsage(userId, feature, utcDayStart(deps.now()), options);
  return canUse(STANDARD_PLAN, feature, used);
}

/**
 * The plan's cap of a premium feature that is not a job, and what is left today, from `ai_usage`: the
 * coach counts the calls that answered (spec 033 AC5), the weekly insights every call.
 */
export async function premiumUsageCap(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  plan: PlanId,
  feature: PremiumUsageFeature,
): Promise<ReturnType<typeof canUse>> {
  const used = await deps.store.countAiUsage(
    userId,
    feature,
    utcDayStart(deps.now()),
    COUNT_OPTIONS[feature],
  );
  return canUse(plan, feature, used);
}

/**
 * The plan's cap of a premium feature today and what is left (spec 028 AC9): its jobs of the UTC day,
 * cancelled and failed ones included, but those the budget refused.
 */
export async function premiumCap(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  plan: PlanId,
  feature: PremiumJobFeature,
): Promise<ReturnType<typeof canUse>> {
  const used = await deps.store.countAiJobs(userId, feature, utcDayStart(deps.now()));
  return canUse(plan, feature, used);
}

/** `GET /me/entitlements` (spec 028 AC10): the plan, each capped feature's cap and what is left. */
export async function entitlementsView(
  deps: Pick<Deps, 'store' | 'now' | 'premiumAiAccess'>,
  user: AuthUser,
): Promise<EntitlementsResponse> {
  const plan = await planOf(deps, user);
  const allowances = await Promise.all(
    CappedFeatureSchema.options.map(async (feature): Promise<[CappedFeature, FeatureAllowance]> => {
      const { cap, remaining } = isPremiumJobFeature(feature)
        ? await premiumCap(deps, user.userId, plan, feature)
        : isPremiumFeature(feature)
          ? await premiumUsageCap(deps, user.userId, plan, feature)
          : await dailyCap(deps, user.userId, feature);
      return [feature, { cap, remaining }];
    }),
  );
  return {
    plan,
    premium: isPremiumPlan(plan),
    features: Object.fromEntries(allowances) as Record<CappedFeature, FeatureAllowance>,
    mealPlanMode: MEAL_PLAN_MODES[plan],
  };
}
