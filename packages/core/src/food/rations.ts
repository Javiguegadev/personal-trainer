import { FOOD_LOG_LIMITS, MEAL_DRAFT_LIMITS, type Portion } from '@pt/contracts';
import { portionGrams, type PortionFood } from './nutrition';
import type { QuickAddValues } from './quick-add';

/**
 * A portion eaten `factor` times (spec 038 AC11): the same serving when the count can be written in
 * the log, else its grams. Null past the largest amount of the food log.
 */
export function scalePortion(food: PortionFood, portion: Portion, factor: number): Portion | null {
  if (factor === 1) return portion;
  const grams = portionGrams(portion, food);
  if (grams === null) return null;
  // Never under the smallest amount of the log: a gram of a spice does not stop a shared plate.
  const scaled = Math.max(Math.round(grams * factor * 10) / 10, FOOD_LOG_LIMITS.gramsMin);
  if (scaled > FOOD_LOG_LIMITS.gramsMax) return null;
  if (portion.kind === 'serving') {
    // Rounded: a ratio such as 1 / 1.5 must bring 3 servings back to exactly 2.
    const servings = Math.round(portion.servings * factor * 1000) / 1000;
    const { servingsMin, servingsMax, servingsStep } = FOOD_LOG_LIMITS;
    if (
      servings >= servingsMin &&
      servings <= servingsMax &&
      Number.isInteger(servings / servingsStep)
    ) {
      return { ...portion, servings };
    }
  }
  return { kind: 'grams', grams: scaled };
}

/** A quick add eaten `factor` times; null past the limits of the food log. */
export function scaleQuickAdd<T extends QuickAddValues>(values: T, factor: number): T | null {
  if (factor === 1) return values;
  const macro = (value: number | null) =>
    value === null ? null : Math.round(value * factor * 10) / 10;
  const scaled = {
    ...values,
    kcal: Math.round(values.kcal * factor),
    proteinG: macro(values.proteinG),
    carbsG: macro(values.carbsG),
    fatG: macro(values.fatG),
  };
  const macros = [scaled.proteinG, scaled.carbsG, scaled.fatG];
  const tooBig =
    scaled.kcal > FOOD_LOG_LIMITS.quickAddKcalMax ||
    macros.some((value) => value !== null && value > FOOD_LOG_LIMITS.quickAddMacroMax);
  return tooBig ? null : scaled;
}

/** The next value of "Raciones", within ½ and 5. */
export function stepRations(rations: number, direction: 1 | -1): number {
  const { rationsMin, rationsMax, rationsStep } = MEAL_DRAFT_LIMITS;
  return Math.min(rationsMax, Math.max(rationsMin, rations + direction * rationsStep));
}
