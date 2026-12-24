import type {
  DailyCheckin,
  PlannedWorkout,
  Profile,
  WaterDayResponse,
  WaterEntry,
  Workout,
} from '@pt/contracts';
import {
  addDays,
  waterCaution,
  waterDay,
  waterTotals,
  waterWeekStart,
  type ChallengeWaterDay,
} from '@pt/core';
import type { Deps } from '../deps';

/**
 * The water of a day (spec 023 AC1–AC7), built by `waterDay` in `@pt/core` from the rows of the 7 days
 * ending on it. Null without a profile.
 */
export async function loadWaterDay(
  deps: Pick<Deps, 'store'>,
  userId: string,
  date: string,
  today: string,
): Promise<WaterDayResponse | null> {
  const { store } = deps;
  const me = await store.getMe(userId);
  const profile = me.profile;
  if (!profile) return null;
  const from = waterWeekStart(date);
  const [entries, drinks, days, ownTargetMl, workouts, plan, checkins] = await Promise.all([
    store.listWaterEntries(userId, from, date),
    store.listWaterFoodDrinks(userId, from, date),
    store.listWaterDays(userId, from, date),
    store.getWaterTarget(userId),
    store.listWorkouts(userId, from, date),
    store.listPlan(userId, from, date),
    store.listCheckins(userId, from, date),
  ]);
  return waterDay({
    date,
    today,
    profile,
    ownTargetMl,
    entries,
    drinks,
    days,
    checkins,
    logged: workouts,
    planned: plan.workouts,
  });
}

/**
 * What was drunk and the target of each day of whole weeks (spec 036), from a Monday to a Sunday. The
 * caller already has the rest of the logs of those days.
 */
export async function loadWaterHistory(
  { store }: Pick<Deps, 'store'>,
  userId: string,
  input: {
    profile: Profile;
    from: string;
    to: string;
    today: string;
    workouts: readonly Workout[];
    plannedWorkouts: readonly PlannedWorkout[];
    checkins: readonly DailyCheckin[];
  },
): Promise<ChallengeWaterDay[]> {
  const { profile, from, to, today, workouts, plannedWorkouts, checkins } = input;
  const [entries, drinks, days, ownTargetMl] = await Promise.all([
    store.listWaterEntries(userId, from, to),
    store.listWaterFoodDrinks(userId, from, to),
    store.listWaterDays(userId, from, to),
    store.getWaterTarget(userId),
  ]);
  const history: ChallengeWaterDay[] = [];
  for (let sunday = addDays(from, 6); sunday <= to; sunday = addDays(sunday, 7)) {
    history.push(
      ...waterDay({
        date: sunday,
        today,
        profile,
        ownTargetMl,
        entries,
        drinks,
        days,
        checkins,
        logged: workouts,
        planned: plannedWorkouts,
      }).week.map((day) => ({
        ...day,
        caution: waterCaution(
          entries.filter((e) => e.localDate === day.localDate),
          day.totalMl,
        ),
      })),
    );
  }
  return history;
}

/** What the day counts without the entry `id` (AC10): its other entries and the food log's drinks. */
export async function countedWithout(
  deps: Pick<Deps, 'store'>,
  userId: string,
  entry: Pick<WaterEntry, 'id' | 'localDate'>,
): Promise<number> {
  const [entries, drinks] = await Promise.all([
    deps.store.listWaterEntries(userId, entry.localDate, entry.localDate),
    deps.store.listWaterFoodDrinks(userId, entry.localDate, entry.localDate),
  ]);
  return waterTotals(
    entries.filter((e) => e.id !== entry.id),
    drinks,
  ).totalMl;
}
