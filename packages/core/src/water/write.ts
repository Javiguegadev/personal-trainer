import { WATER_LIMITS, type Locale, type Units } from '@pt/contracts';
import { addDays, daysBetween, isPlausibleClientDate } from '../dates';
import { formatDecimal } from '../format';
import { flOzToMl, mlToFlOz } from '../units';

/**
 * The checks of a water write or read (spec 023 AC10, AC12), shared by the API and the app. They
 * answer with the field and the reason, as the API's 400 `validation_error` does.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day of a read or a write: not in the future, at most a year back (AC12). */
export function checkWaterDay(
  date: { localDate: string; today: string },
  now: Date,
): Record<string, string> | null {
  if (!isPlausibleClientDate(date.today, now.toISOString())) return { today: 'implausible' };
  if (date.localDate > date.today) return { localDate: 'in_future' };
  if (daysBetween(date.localDate, date.today) > WATER_LIMITS.historyDays) {
    return { localDate: 'too_old' };
  }
  return null;
}

/** A write: the day's checks, and a device clock not more than a day ahead (as every log). */
export function checkWaterWrite(
  write: { localDate: string; today: string; recordedAt: string },
  now: Date,
): Record<string, string> | null {
  const day = checkWaterDay(write, now);
  if (day) return day;
  if (Date.parse(write.recordedAt) > now.getTime() + DAY_MS) return { recordedAt: 'in_future' };
  return null;
}

/**
 * An entry that would take the day's count above 10 L is refused (AC10). `countedMl` is what the day
 * counts without this entry (its other entries and the drinks of the food log).
 */
export function checkWaterDayLimit(countedMl: number, ml: number): Record<string, string> | null {
  return countedMl + ml > WATER_LIMITS.dayMaxMl ? { ml: 'day_limit' } : null;
}

/** The days the app lets the user add or delete an entry: today and the 6 before (AC12). */
export function canEditWaterDay(date: string, today: string): boolean {
  return date <= today && date >= addDays(today, -WATER_LIMITS.editDaysBack);
}

/**
 * When an entry added now was drunk (AC5): now on today; on one of the days before (D17), the same
 * clock time on that day.
 */
export function waterDrankAt(localDate: string, today: string, now: Date): string {
  return new Date(now.getTime() - daysBetween(localDate, today) * DAY_MS).toISOString();
}

/** The units "Otra cantidad" offers (AC5): ml or L for metric users, fl oz for imperial ones. */
export type WaterAmountUnit = 'ml' | 'l' | 'fl_oz';

export function waterAmountUnits(units: Units): WaterAmountUnit[] {
  return units === 'imperial' ? ['fl_oz', 'ml'] : ['ml', 'l'];
}

/**
 * "Otra cantidad" (AC5) to whole ml, or the reason it is refused: 10–2000 ml (AC12). A value in L or
 * fl oz is converted first.
 */
export function waterAmountToMl(
  value: number | null,
  unit: WaterAmountUnit,
): { ml: number } | { error: 'required' | 'too_small' | 'too_big' } {
  if (value === null || !Number.isFinite(value) || value <= 0) return { error: 'required' };
  const ml = waterValueToMl(value, unit);
  if (ml < WATER_LIMITS.entryMinMl) return { error: 'too_small' };
  if (ml > WATER_LIMITS.entryMaxMl) return { error: 'too_big' };
  return { ml };
}

/** An amount typed in `unit` to whole ml, without limits. */
export function waterValueToMl(value: number, unit: WaterAmountUnit): number {
  return Math.round(unit === 'l' ? value * 1000 : unit === 'fl_oz' ? flOzToMl(value) : value);
}

/** The user's own target (AC3) to whole ml, or the reason it is refused: 0.5–5 L. */
export function waterOwnTargetToMl(
  value: number | null,
  unit: WaterAmountUnit,
): { ml: number } | { error: 'required' | 'too_small' | 'too_big' } {
  if (value === null || !Number.isFinite(value) || value <= 0) return { error: 'required' };
  const ml = waterValueToMl(value, unit);
  if (ml < WATER_LIMITS.ownTargetMinMl) return { error: 'too_small' };
  if (ml > WATER_LIMITS.ownTargetMaxMl) return { error: 'too_big' };
  return { ml };
}

/** An amount in ml as the text of a field in `unit`: "2,5" L, "1800" ml, "64" or "8,5" fl oz. */
export function waterFieldFromMl(ml: number, unit: WaterAmountUnit, locale: Locale): string {
  if (unit === 'l') return formatDecimal(ml / 1000, locale, 2);
  if (unit === 'fl_oz') return formatDecimal(mlToFlOz(ml), locale, 1);
  return String(Math.round(ml));
}
