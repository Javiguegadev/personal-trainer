import {
  WATER_LIMITS,
  type WaterDay,
  type WaterDayResponse,
  type WaterEntry,
  type WaterFoodDrink,
} from '@pt/contracts';
import { addDays, waterTarget, waterTargetInput, waterTotals } from '@pt/core';
import type { Deps } from '../deps';

type DayDrink = WaterFoodDrink & { localDate: string };

const ofDay = <T extends { localDate: string }>(rows: readonly T[], date: string) =>
  rows.filter((row) => row.localDate === date);

const withoutDay = ({ localDate: _, ...drink }: DayDrink): WaterFoodDrink => drink;

/**
 * The water of a day (spec 023 AC1–AC7): its target with the parts, the formula's input (D9), the
 * entries, the counted drinks of the food log, and the 7 days ending on it. Null without a profile.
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
  const from = addDays(date, -(WATER_LIMITS.weekDays - 1));
  const [entries, drinks, days, ownTargetMl, workouts, plan, checkins] = await Promise.all([
    store.listWaterEntries(userId, from, date),
    store.listWaterFoodDrinks(userId, from, date),
    store.listWaterDays(userId, from, date),
    store.getWaterTarget(userId),
    store.listWorkouts(userId, from, date),
    store.listPlan(userId, from, date),
    store.listCheckins(userId, from, date),
  ]);
  const hotOf = (day: string) => days.some((d: WaterDay) => d.localDate === day && d.hotDay);

  const dayOf = (day: string) => {
    const input = waterTargetInput({
      profile,
      week: profile.week,
      checkin: checkins.find((c) => c.localDate === day) ?? null,
      ownTargetMl,
      date: day,
      today,
      logged: workouts,
      planned: plan.workouts,
    });
    const dayEntries = ofDay(entries, day);
    const dayDrinks = ofDay(drinks, day).map(withoutDay);
    return {
      input,
      target: waterTarget(input, hotOf(day)),
      entries: dayEntries,
      drinks: dayDrinks,
      totals: waterTotals(dayEntries, dayDrinks),
    };
  };

  const week = Array.from({ length: WATER_LIMITS.weekDays }, (_, i) => {
    const day = addDays(from, i);
    const { target, totals } = dayOf(day);
    return { localDate: day, totalMl: totals.totalMl, targetMl: target.ml };
  });
  const current = dayOf(date);
  return {
    localDate: date,
    target: current.target,
    targetInput: current.input,
    hotDay: hotOf(date),
    entries: current.entries,
    foodDrinks: current.drinks,
    foodLogMl: current.totals.foodLogMl,
    totalMl: current.totals.totalMl,
    week,
  };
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
