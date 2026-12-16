import type { WaterDayResponse, WaterEntry } from '@pt/contracts';
import { waterDay, waterTotals, waterWeekStart } from '@pt/core';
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
