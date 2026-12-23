import { AiUnavailableError } from '@pt/ai';
import {
  INSIGHT_AI_LIMITS,
  INSIGHT_RULES,
  type InsightPattern,
  type InsightTextsRequest,
  type Locale,
  type WeeklyInsights,
  type WeeklyInsightsResponse,
} from '@pt/contracts';
import {
  addDays,
  clientToday,
  insightTextsFromAi,
  insightWords,
  insightsFrom,
  insightsOffered,
  insightsSlice,
  reviewWeekToShow,
  weeklyInsights,
} from '@pt/core';
import { format, messages } from '@pt/i18n';
import type { AuthUser, Deps, StoredWeeklyInsights } from '../deps';
import { budgetAllows, recordAiCall, recordAiFailure } from './ai-budget';
import { planOf, premiumUsageCap } from './entitlements';
import { effectiveMe } from './targets';

/**
 * Weekly insights (spec 035): the facts of the last complete week, computed by `@pt/core` on their first
 * read and stored with their numbers; and, on a premium plan, their words by Claude Haiku 5.5, asked for
 * when the review opens and stored after core's checks.
 */
type InsightDeps = Pick<
  Deps,
  'store' | 'now' | 'premiumAiAccess' | 'aiDailyBudgetUsd' | 'monitor' | 'wordInsights'
>;

export type InsightTextsOutcome = WeeklyInsights | 'not_entitled' | 'not_found' | 'cap_reached';

const view = ({ aiCalls: _, ...insights }: StoredWeeklyInsights): WeeklyInsights => insights;

/** The app's fixed wording of a fact: what the model reads too. */
export function insightFact(pattern: InsightPattern, locale: Locale): string {
  const { wording, values } = insightWords(pattern, locale);
  return format(messages[locale].insights.facts[wording], values);
}

/** The scopes the user's linked professionals look after (AC14). */
async function managedBy(deps: Pick<Deps, 'store'>, userId: string) {
  const scopes = (await deps.store.listClientLinks(userId)).flatMap(({ link }) =>
    link.status === 'active' ? link.scopes : [],
  );
  return { nutrition: scopes.includes('nutrition'), training: scopes.includes('training') };
}

/** `GET /me/insights` (AC1 to AC6, AC12): only the last complete week is computed, no backfill. */
export async function getInsights(
  deps: InsightDeps,
  user: AuthUser,
  today: string,
): Promise<WeeklyInsightsResponse> {
  const { userId } = user;
  const none: WeeklyInsightsResponse = { insights: null, history: [], textsAvailable: false };
  const { profile, targets } = await effectiveMe(deps, userId);
  if (!profile?.onboardingCompletedAt || profile.jobActivity === null) return none;
  if (!insightsOffered(profile.safetyFlags)) return none;
  const { weekStart } = reviewWeekToShow({
    today,
    onboardedOn: profile.onboardingCompletedAt.slice(0, 10),
    flags: profile.safetyFlags,
  });
  if (!weekStart) return none;

  const stored = await deps.store.listWeeklyInsights(userId, INSIGHT_RULES.historyWeeks + 1);
  let insights = stored.find((i) => i.weekStart === weekStart) ?? null;
  if (!insights) {
    const from = insightsFrom(weekStart);
    const sunday = addDays(weekStart, 6);
    const [mealItems, workouts, checkins, plan, managed] = await Promise.all([
      deps.store.listMealItems(userId, from, sunday),
      deps.store.listWorkouts(userId, from, sunday),
      deps.store.listCheckins(userId, from, sunday),
      deps.store.listPlan(userId, from, sunday),
      managedBy(deps, userId),
    ]);
    const repeatFrom = addDays(weekStart, -7 * INSIGHT_RULES.repeatWeeks);
    const draft = weeklyInsights({
      weekStart,
      profile,
      mealItems,
      workouts,
      checkins,
      plannedWorkouts: plan.workouts,
      targets,
      managed,
      recentKinds: stored
        .filter((i) => i.weekStart >= repeatFrom && i.weekStart < weekStart)
        .flatMap((i) => i.patterns.map((p) => p.kind)),
    });
    if (!draft) return none;
    insights = await deps.store.insertWeeklyInsights(userId, draft, deps.now());
  }
  return {
    insights: view(insights),
    history: stored
      .filter((i) => i.weekStart < weekStart)
      .slice(0, INSIGHT_RULES.historyWeeks)
      .map(view),
    textsAvailable: await textsAvailable(deps, user, insights),
  };
}

/** Whether a call could be made now; the app asks only when the stored text is not in its language. */
async function textsAvailable(
  deps: InsightDeps,
  user: AuthUser,
  insights: StoredWeeklyInsights,
): Promise<boolean> {
  if (insights.patterns.length === 0) return false;
  if (insights.aiCalls >= INSIGHT_AI_LIMITS.callsPerWeek) return false;
  const plan = await planOf(deps, user);
  return (await premiumUsageCap(deps, user.userId, plan, 'weekly_insights')).allowed;
}

/**
 * `POST /me/insights/{weekStart}/texts` (AC7 to AC10), only for the latest stored week. When the model
 * fails, the insights go back as they were and the app keeps the fixed wording.
 */
export async function writeInsightTexts(
  deps: InsightDeps,
  user: AuthUser,
  weekStart: string,
  { locale }: InsightTextsRequest,
): Promise<InsightTextsOutcome> {
  const { userId } = user;
  const plan = await planOf(deps, user);
  const allowance = await premiumUsageCap(deps, userId, plan, 'weekly_insights');
  if (allowance.cap === 0) return 'not_entitled';

  const { profile, dietaryPrefs } = await deps.store.getMe(userId);
  if (!profile || !insightsOffered(profile.safetyFlags)) return 'not_found';
  const [latest] = await deps.store.listWeeklyInsights(userId, 1);
  if (latest?.weekStart !== weekStart) return 'not_found';
  if (latest.patterns.length === 0 || latest.texts?.locale === locale) return view(latest);

  if (!allowance.allowed) return 'cap_reached';
  // A spent budget makes no call, so it takes none of the week's three (AC8)
  if (!(await budgetAllows(deps, 'premium'))) return view(latest);
  if (!(await deps.store.takeInsightCall(userId, weekStart))) return view(latest);

  const flags = profile.safetyFlags;
  const slice = insightsSlice({
    profile,
    patterns: latest.patterns,
    factOf: (pattern) => insightFact(pattern, locale),
    locale,
    today: clientToday(deps.now(), profile.week.dayStartMinute),
  });
  try {
    const { output, usage } = await deps.wordInsights(slice);
    await recordAiCall(deps, userId, usage);
    const { texts } = insightTextsFromAi(output, { slice, flags, prefs: dietaryPrefs });
    // Nothing passed the checks: the next opening may try again
    if (texts.opening === null && texts.facts.every((f) => f.text === null)) return view(latest);
    await deps.store.setInsightTexts(userId, weekStart, texts);
    return { ...view(latest), texts };
  } catch (failure) {
    if (!(failure instanceof AiUnavailableError)) throw failure;
    await recordAiFailure(deps, userId, failure);
    return view(latest);
  }
}
