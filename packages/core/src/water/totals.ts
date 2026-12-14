import {
  WATER_LIMITS,
  type MealItem,
  type SafetyFlag,
  type WaterEntry,
  type WaterFoodDrink,
  type WaterTarget,
} from '@pt/contracts';
import { showsFoodNumbers } from '../food/nutrition';

/**
 * What counts as drunk on a day (spec 023 AC5, AC6): the counter's entries plus the drinks of the food
 * log measured in ml, alcoholic ones excluded (the API knows the food and leaves them out).
 */

export type WaterMealItem = Pick<MealItem, 'id' | 'mealType' | 'label' | 'grams' | 'unit'>;

/** The ml a meal item adds, or null when it is not a drink in ml (a food in g, a quick add). */
export function mealItemDrinkMl(item: Pick<MealItem, 'grams' | 'unit'>): number | null {
  if (item.unit !== 'ml' || item.grams === null) return null;
  return Math.round(item.grams);
}

/** The drinks in ml of a day's food log; `isAlcoholic` is answered from the foods (AC6, D7). */
export function foodLogDrinks(
  items: readonly WaterMealItem[],
  isAlcoholic: (item: WaterMealItem) => boolean,
): WaterFoodDrink[] {
  return items.flatMap((item) => {
    const ml = mealItemDrinkMl(item);
    if (ml === null || isAlcoholic(item)) return [];
    return [{ mealItemId: item.id, mealType: item.mealType, label: item.label, ml }];
  });
}

/**
 * The counted drinks as the device sees them now (D6): a meal item deleted offline stops counting at
 * once, and one changed offline counts its new amount. Without the food log in the cache, the API's.
 */
export function currentFoodDrinks(
  drinks: readonly WaterFoodDrink[],
  mealItems: readonly Pick<MealItem, 'id' | 'grams' | 'unit'>[] | null,
): WaterFoodDrink[] {
  if (mealItems === null) return [...drinks];
  const byId = new Map(mealItems.map((item) => [item.id, item]));
  return drinks.flatMap((drink) => {
    const item = byId.get(drink.mealItemId);
    if (!item) return [];
    const ml = mealItemDrinkMl(item);
    return ml === null ? [] : [{ ...drink, ml }];
  });
}

export interface WaterTotals {
  /** The counter's entries. */
  waterMl: number;
  /** "de otras bebidas" (AC6). */
  foodLogMl: number;
  totalMl: number;
}

export function waterTotals(
  entries: readonly Pick<WaterEntry, 'ml'>[],
  drinks: readonly Pick<WaterFoodDrink, 'ml'>[],
): WaterTotals {
  const waterMl = entries.reduce((sum, entry) => sum + entry.ml, 0);
  const foodLogMl = drinks.reduce((sum, drink) => sum + drink.ml, 0);
  return { waterMl, foodLogMl, totalMl: waterMl + foodLogMl };
}

/**
 * The caution of AC10, shown once: more than 1 L of water entries within 60 minutes (the kidneys
 * clear about 0.8–1.0 L an hour), or more than 5 L counted in the day. Sport and heat included.
 */
export function waterCaution(
  entries: readonly Pick<WaterEntry, 'ml' | 'drankAt'>[],
  totalMl: number,
): boolean {
  if (totalMl > WATER_LIMITS.cautionDayMl) return true;
  const windowMs = WATER_LIMITS.cautionWindowMinutes * 60_000;
  const times = entries
    .map((entry) => ({ at: Date.parse(entry.drankAt), ml: entry.ml }))
    .sort((a, b) => a.at - b.at);
  let start = 0;
  let sum = 0;
  for (const entry of times) {
    sum += entry.ml;
    while (entry.at - times[start]!.at > windowMs) {
      sum -= times[start]!.ml;
      start++;
    }
    if (sum > WATER_LIMITS.cautionWindowMl) return true;
  }
  return false;
}

/** What the card shows (AC5, AC9, AC11). */
export interface WaterCardView extends WaterTotals {
  /** Null without a number (AC3). */
  targetMl: number | null;
  /** 0–1 for the bar; full once the target is reached, never past it (AC9). */
  fraction: number;
  /** "Objetivo cumplido", never with `ed_soft_stop` (AC11). */
  reached: boolean;
  /** "Te faltan 1,2 L" before the target (D19); null once reached, without a number, or with
   * `ed_soft_stop` (AC11). */
  leftMl: number | null;
  caution: boolean;
  /** The 7-day comparison of the detail, never with `ed_soft_stop` (AC11). */
  showsHistory: boolean;
}

export function waterCardView(input: {
  entries: readonly Pick<WaterEntry, 'ml' | 'drankAt'>[];
  drinks: readonly Pick<WaterFoodDrink, 'ml'>[];
  target: Pick<WaterTarget, 'ml'>;
  flags: readonly SafetyFlag[];
}): WaterCardView {
  const totals = waterTotals(input.entries, input.drinks);
  const targetMl = input.target.ml;
  const plain = showsFoodNumbers(input.flags);
  const left = targetMl === null ? 0 : targetMl - totals.totalMl;
  return {
    ...totals,
    targetMl,
    fraction: targetMl === null || targetMl <= 0 ? 0 : Math.min(1, totals.totalMl / targetMl),
    reached: plain && targetMl !== null && totals.totalMl >= targetMl,
    leftMl: plain && left > 0 ? left : null,
    caution: waterCaution(input.entries, totals.totalMl),
    showsHistory: plain,
  };
}
