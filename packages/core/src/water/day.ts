import {
  WATER_LIMITS,
  type Profile,
  type WaterDay,
  type WaterDayResponse,
  type WaterEntry,
  type WaterFoodDrink,
} from '@pt/contracts';
import { addDays } from '../dates';
import type { ShiftCheckin } from '../week/day';
import type { TypicalWeek } from '../week/typical';
import {
  waterTarget,
  waterTargetInput,
  type WaterLoggedSession,
  type WaterPlannedSession,
} from './target';
import { waterTotals } from './totals';

/** A counted drink of the food log with its day, as the API's store and the mock list them. */
export type WaterDayDrink = WaterFoodDrink & { localDate: string };

export interface WaterDayInput {
  date: string;
  today: string;
  profile: Pick<
    Profile,
    'sex' | 'weightKg' | 'jobActivity' | 'plannedActivities' | 'safetyFlags'
  > & {
    week: Pick<TypicalWeek, 'workBlocks'>;
  };
  ownTargetMl: number | null;
  /** The live rows of the 7 days ending on `date`; rows of other days are ignored. */
  entries: readonly WaterEntry[];
  drinks: readonly WaterDayDrink[];
  days: readonly WaterDay[];
  checkins: readonly ShiftCheckin[];
  logged: readonly WaterLoggedSession[];
  planned: readonly WaterPlannedSession[];
}

/** The first day of the 7 the response covers. */
export function waterWeekStart(date: string): string {
  return addDays(date, -(WATER_LIMITS.weekDays - 1));
}

/**
 * `GET /me/water` (spec 023 AC1–AC7): the day's target with its parts, the formula's input (D9), the
 * entries, the counted drinks of the food log, and the 7 days ending on it. Shared by the API and the
 * mock backend.
 */
export function waterDay(input: WaterDayInput): WaterDayResponse {
  const hotOf = (day: string) => input.days.some((d) => d.localDate === day && d.hotDay);
  const dayOf = (day: string) => {
    const targetInput = waterTargetInput({
      profile: input.profile,
      week: input.profile.week,
      checkin: input.checkins.find((c) => c.localDate === day) ?? null,
      ownTargetMl: input.ownTargetMl,
      date: day,
      today: input.today,
      logged: input.logged,
      planned: input.planned,
    });
    const entries = input.entries.filter((entry) => entry.localDate === day);
    const drinks = input.drinks
      .filter((drink) => drink.localDate === day)
      .map(({ localDate: _, ...drink }) => drink);
    return {
      targetInput,
      target: waterTarget(targetInput, hotOf(day)),
      entries,
      drinks,
      totals: waterTotals(entries, drinks),
    };
  };

  const from = waterWeekStart(input.date);
  const week = Array.from({ length: WATER_LIMITS.weekDays }, (_, i) => {
    const day = addDays(from, i);
    const { target, totals } = dayOf(day);
    return { localDate: day, totalMl: totals.totalMl, targetMl: target.ml };
  });
  const current = dayOf(input.date);
  return {
    localDate: input.date,
    target: current.target,
    targetInput: current.targetInput,
    hotDay: hotOf(input.date),
    entries: current.entries,
    foodDrinks: current.drinks,
    foodLogMl: current.totals.foodLogMl,
    totalMl: current.totals.totalMl,
    week,
  };
}

/** Entries in the order the API lists them: by time drunk. */
const byDrankAt = (a: WaterEntry, b: WaterEntry) =>
  a.drankAt.localeCompare(b.drankAt) || a.id.localeCompare(b.id);

/**
 * The day with its entries replaced, shown at once while the write waits for coverage (AC8): the
 * totals and the day's line of the 7 days follow.
 */
export function withWaterEntries(
  day: WaterDayResponse,
  entries: readonly WaterEntry[],
): WaterDayResponse {
  const sorted = [...entries].sort(byDrankAt);
  const totals = waterTotals(sorted, day.foodDrinks);
  return {
    ...day,
    entries: sorted,
    foodLogMl: totals.foodLogMl,
    totalMl: totals.totalMl,
    week: day.week.map((line) =>
      line.localDate === day.localDate ? { ...line, totalMl: totals.totalMl } : line,
    ),
  };
}

/**
 * The day after the hot-day chip or the own target changed, computed on the device from the formula's
 * input (D9), so it shows at once offline. An own target applies to every day of the 7; when it is
 * removed, the other days keep their numbers until the API answers.
 */
export function withWaterTargetChange(
  day: WaterDayResponse,
  change: { hotDay?: boolean; ownTargetMl?: number | null },
): WaterDayResponse {
  const hotDay = change.hotDay ?? day.hotDay;
  const targetInput =
    change.ownTargetMl === undefined
      ? day.targetInput
      : { ...day.targetInput, ownTargetMl: change.ownTargetMl };
  const target = waterTarget(targetInput, hotDay);
  const own = change.ownTargetMl ?? null;
  return {
    ...day,
    hotDay,
    targetInput,
    target,
    week: day.week.map((line) => {
      if (line.localDate === day.localDate) return { ...line, targetMl: target.ml };
      return own === null ? line : { ...line, targetMl: own };
    }),
  };
}
