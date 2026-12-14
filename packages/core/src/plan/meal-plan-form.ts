import { MEAL_PLAN_LIMITS } from '@pt/contracts';
import { addDays, weekDays, weekStartOf } from '../dates';
import { planTargetWeeks } from './horizon';

/**
 * The days of the "Proponer menú" form (spec 025 AC4): the rest of this week, next week, or days
 * picked from the plan horizon (spec 013 AC1), at most `MEAL_PLAN_LIMITS.daysMax`.
 */

export type MealPlanDayOption = 'rest_of_week' | 'next_week' | 'pick';

export interface MealPlanDayChoices {
  /** Today to Sunday. */
  restOfWeek: string[];
  /** Next Monday to Sunday. */
  nextWeek: string[];
  /** Today to the end of the horizon. */
  pickable: string[];
}

export function mealPlanDayChoices(today: string): MealPlanDayChoices {
  const weekStart = weekStartOf(today);
  return {
    restOfWeek: weekDays(weekStart).filter((day) => day >= today),
    nextWeek: weekDays(addDays(weekStart, 7)),
    pickable: planTargetWeeks(today).flatMap((week) => week.days),
  };
}

/** A tapped day: removed when picked, else added in date order unless the plan is full. */
export function togglePlanDay(picked: readonly string[], day: string): readonly string[] {
  if (picked.includes(day)) return picked.filter((d) => d !== day);
  if (picked.length >= MEAL_PLAN_LIMITS.daysMax) return picked;
  return [...picked, day].sort();
}

/** The request's days for the chosen option; picked days outside the horizon are dropped. */
export function mealPlanDays(
  option: MealPlanDayOption,
  picked: readonly string[],
  choices: MealPlanDayChoices,
): string[] {
  if (option === 'rest_of_week') return choices.restOfWeek;
  if (option === 'next_week') return choices.nextWeek;
  const pickable = new Set(choices.pickable);
  return picked.filter((day) => pickable.has(day)).sort();
}
