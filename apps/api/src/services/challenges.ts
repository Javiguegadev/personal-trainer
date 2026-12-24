import {
  CHALLENGE_RULES,
  AchievementCodeSchema,
  type ChallengeKind,
  type ChallengesResponse,
  type WeeklyChallenge,
} from '@pt/contracts';
import {
  addDays,
  challengesFrom,
  challengesPaused,
  challengesResponse,
  challengesStatus,
  challengeWeek,
  daysPlannedAhead,
  earnedAchievements,
  noChallenges,
  recentChallengeKinds,
  weeklyChallenges,
  weekStartOf,
  type ChallengeLogs,
} from '@pt/core';
import type { Deps, StoredChallenges } from '../deps';
import { effectiveMe, type EffectiveMe } from './targets';
import { loadWaterHistory } from './water';

/**
 * Weekly challenges and achievements (spec 036): `@pt/core` picks and counts, and each read stores what it
 * finds new (the week's offers, a challenge completed, an achievement reached). What is stored is final.
 */
type ChallengeDeps = Pick<Deps, 'store' | 'now'>;

/** A lifetime of logs for "semanas con 4 días apuntados". */
const HISTORY_START = '2020-01-01';

interface Context {
  me: EffectiveMe & { profile: NonNullable<EffectiveMe['profile']> };
  today: string;
  /** The Monday of today's week. */
  weekStart: string;
  /** No challenges until the next Monday (AC13). */
  paused: boolean;
}

/** Null when nothing may be shown: the answer says only `off` or `hidden`. */
async function open(
  deps: ChallengeDeps,
  userId: string,
  today: string,
): Promise<Context | ChallengesResponse> {
  const [me, enabled] = await Promise.all([
    effectiveMe(deps, userId),
    deps.store.getChallengesEnabled(userId),
  ]);
  const { profile } = me;
  const status = challengesStatus(profile, enabled ?? true, today);
  if (status !== 'on' || !profile) return noChallenges(status);
  const weekStart = weekStartOf(today);
  return {
    me: { ...me, profile },
    today,
    weekStart,
    paused: challengesPaused({
      weekStart,
      birthDate: profile.birthDate,
      safetyEvents: me.safetyEvents,
    }),
  };
}

/** The logs of the four weeks before and the current one: they also cover the week that just ended (AC8). */
async function loadLogs(
  deps: ChallengeDeps,
  userId: string,
  { me, today, weekStart }: Context,
): Promise<ChallengeLogs> {
  const from = challengesFrom(weekStart);
  const to = addDays(weekStart, 6);
  const [mealItems, workouts, plan, checkins, plannedMeals] = await Promise.all([
    deps.store.listMealItems(userId, from, to),
    deps.store.listWorkouts(userId, from, to),
    deps.store.listPlan(userId, from, to),
    deps.store.listCheckins(userId, from, to),
    deps.store.listPlannedMealTimes(userId, from, to),
  ]);
  return {
    mealItems,
    workouts,
    plannedMeals,
    plannedWorkouts: plan.workouts,
    checkins,
    water: await loadWaterHistory(deps, userId, {
      profile: me.profile,
      from,
      to,
      today,
      workouts,
      plannedWorkouts: plan.workouts,
      checkins,
    }),
    targets: me.targets,
  };
}

/** Stores a week's completion the first time it is seen (AC7), also a late one of the week before (AC8). */
async function settle(
  deps: ChallengeDeps,
  userId: string,
  row: StoredChallenges,
  logs: ChallengeLogs,
  { me, today }: Context,
): Promise<{ row: StoredChallenges; view: WeeklyChallenge }> {
  const view = challengeWeek(row, logs, me.profile.safetyFlags, today);
  if (row.completedOn !== null || view.completedOn === null || !view.chosen) return { row, view };
  const { completedOn } = view;
  const { points } = CHALLENGE_RULES;
  const stored = await deps.store.completeChallenge(userId, {
    weekStart: row.weekStart,
    kind: view.chosen.kind,
    completedOn,
    points,
  });
  // The choice changed on another device meanwhile: its own read brings the new state
  return stored ? { row: { ...row, completedOn, points }, view } : { row, view };
}

async function storeNewAchievements(
  deps: ChallengeDeps,
  userId: string,
  weeks: readonly StoredChallenges[],
  { me, today, weekStart }: Context,
) {
  const { store } = deps;
  const stored = await store.listAchievements(userId);
  if (stored.length === AchievementCodeSchema.options.length) return stored;
  const known = new Set(stored.map((a) => a.code));
  const [history, sets, loggedDays, plannedMeals] = await Promise.all([
    store.getAchievementHistory(userId),
    store.listExerciseSetRows(userId),
    store.listLoggedDays(userId, HISTORY_START, today),
    store.listPlannedMealTimes(userId, HISTORY_START, addDays(weekStart, 6)),
  ]);
  const fresh = earnedAchievements({
    workoutDays: history.workoutDays,
    sets,
    loggedDays,
    firstRecipeOn: history.firstRecipeOn,
    plannedAheadDays: daysPlannedAhead(plannedMeals),
    challengesOn: weeks.flatMap((w) => w.completedOn ?? []),
    flags: me.profile.safetyFlags,
    today,
  }).filter((a) => !known.has(a.code));
  await store.addAchievements(userId, fresh, deps.now());
  return [...stored, ...fresh.map((a) => ({ ...a, seen: false }))];
}

/** `GET /me/challenges` (AC1 to AC13). */
export async function getChallenges(
  deps: ChallengeDeps,
  userId: string,
  today: string,
): Promise<ChallengesResponse> {
  const context = await open(deps, userId, today);
  if ('status' in context) return context;
  const { weekStart, paused, me } = context;

  let weeks = await deps.store.listChallengeWeeks(userId);
  let current: WeeklyChallenge | null = null;
  if (!paused) {
    const logs = await loadLogs(deps, userId, context);
    if (!weeks.some((w) => w.weekStart === weekStart)) {
      const offers = weeklyChallenges({
        weekStart,
        logs,
        flags: me.profile.safetyFlags,
        recentKinds: recentChallengeKinds(weeks, weekStart),
      });
      const draft = { weekStart, offers, rulesVersion: CHALLENGE_RULES.version };
      weeks = [await deps.store.insertChallengeWeek(userId, draft, deps.now()), ...weeks];
    }
    const lastWeek = addDays(weekStart, -7);
    weeks = await Promise.all(
      weeks.map(async (week) => {
        if (week.weekStart !== weekStart && week.weekStart !== lastWeek) return week;
        const { row, view } = await settle(deps, userId, week, logs, context);
        if (row.weekStart === weekStart) current = view;
        return row;
      }),
    );
  }
  const achievements = await storeNewAchievements(deps, userId, weeks, context);
  return challengesResponse(current, weeks, achievements, today);
}

/** `PUT /me/challenges/{weekStart}` (AC3, AC4): only the current week, while it is not completed. */
export async function chooseChallenge(
  deps: ChallengeDeps,
  userId: string,
  weekStart: string,
  kind: ChallengeKind | null,
  today: string,
): Promise<ChallengesResponse | 'not_found' | 'not_available'> {
  // Reading first stores the week and any completion that just happened
  const { week } = await getChallenges(deps, userId, today);
  if (week?.weekStart !== weekStart) return 'not_found';
  if (week.completedOn !== null) return 'not_available';
  if (kind !== null && !week.offers.some((o) => o.kind === kind && o.available)) {
    return 'not_available';
  }
  if (!(await deps.store.chooseChallenge(userId, weekStart, kind))) return 'not_available';
  return getChallenges(deps, userId, today);
}
