import {
  MEMORY_LIMITS,
  type DayPart,
  type MealItem,
  type MealType,
  type MemoryPattern,
  type PlannedActivity,
  type SafetyFlag,
  type Workout,
} from '@pt/contracts';
import { addDays, isoWeekday, localMinuteOf } from '../dates';
import { namesAlcohol } from '../food/alcohol';
import { withheldFoodName } from '../plan/meal-plan-ai';
import { memoryScreen } from './screen';

/**
 * Habits read from the logs (spec 032 AC5), without AI: the user confirms one before it is remembered.
 * PROVISIONAL thresholds. Nothing about amounts, skipped meals, missed sessions or meal times (the log
 * stores when a meal was written down, not when it was eaten).
 */
export const MEMORY_PATTERN_RULES = {
  /** Days with the same food in the same meal. */
  usualFoodDays: 8,
  /** Usual foods proposed at the same time, one per meal at most. */
  usualFoodsMax: 3,
  /** A longer name would not fit in a memory with its sentence around it. */
  foodNameMax: 60,
  /** Live sessions needed to speak of a part of the day, and the share of them in it. */
  sessionsMin: 6,
  sessionsShare: 0.75,
  /** Weeks, of the four read, with a session on the same weekday. */
  weekdayWeeks: 3,
  /** Minutes after midnight where each part of the day starts; the evening ends at `morning`. */
  dayParts: { morning: 5 * 60, afternoon: 12 * 60, evening: 20 * 60 },
} as const;

export interface MemoryPatternInput {
  today: string;
  timeZone: string;
  flags: readonly SafetyFlag[];
  /** The log of the last 28 days. The caller passes only the curated catalog's foods (spec 025 D39). */
  mealItems: readonly Pick<MealItem, 'foodId' | 'label' | 'localDate' | 'mealType'>[];
  workouts: readonly Pick<Workout, 'kind' | 'inputMethod' | 'startedAt' | 'localDate'>[];
  activities: readonly Pick<PlannedActivity, 'kind' | 'days'>[];
  /** The keys the user already decided on. */
  decided: ReadonlySet<string>;
}

const MEALS: readonly MealType[] = [
  'breakfast',
  'mid_morning',
  'lunch',
  'afternoon_snack',
  'dinner',
];

function usualFoods(input: MemoryPatternInput, inWindow: (date: string) => boolean) {
  const R = MEMORY_PATTERN_RULES;
  if (input.flags.includes('ed_soft_stop') || input.flags.includes('pregnancy')) return [];
  const found: { days: number; pattern: MemoryPattern }[] = [];
  for (const mealType of MEALS) {
    const byFood = new Map<string, { days: Set<string>; last: string; label: string }>();
    for (const item of input.mealItems) {
      if (item.foodId === null || item.mealType !== mealType || !inWindow(item.localDate)) continue;
      const seen = byFood.get(item.foodId);
      if (!seen) {
        byFood.set(item.foodId, {
          days: new Set([item.localDate]),
          last: item.localDate,
          label: item.label.trim(),
        });
        continue;
      }
      seen.days.add(item.localDate);
      if (item.localDate >= seen.last) {
        seen.last = item.localDate;
        seen.label = item.label.trim();
      }
    }
    const [top] = [...byFood]
      .map(([foodId, food]) => ({
        key: `usual_food:${mealType}:${foodId}`,
        days: food.days.size,
        foodName: food.label,
      }))
      .filter((f) => f.days >= R.usualFoodDays && !input.decided.has(f.key))
      .filter((f) => f.foodName.length > 0 && f.foodName.length <= R.foodNameMax)
      .filter(
        (f) =>
          !namesAlcohol(f.foodName) &&
          !withheldFoodName(f.foodName) &&
          memoryScreen(f.foodName) === null,
      )
      .sort((a, b) => b.days - a.days || a.key.localeCompare(b.key));
    if (top) {
      const { days, key, foodName } = top;
      found.push({ days, pattern: { kind: 'usual_food', key, mealType, foodName } });
    }
  }
  // `sort` is stable: ties keep the order of the meals.
  return found
    .sort((a, b) => b.days - a.days)
    .slice(0, R.usualFoodsMax)
    .map((f) => f.pattern);
}

function dayPartOf(minute: number): DayPart {
  const { morning, afternoon, evening } = MEMORY_PATTERN_RULES.dayParts;
  if (minute >= morning && minute < afternoon) return 'morning';
  return minute >= afternoon && minute < evening ? 'afternoon' : 'evening';
}

/** Only live sessions: a session logged afterwards may carry a start time nobody chose. */
function trainingTime(sessions: MemoryPatternInput['workouts'], timeZone: string) {
  const R = MEMORY_PATTERN_RULES;
  const live = sessions.filter((w) => w.inputMethod === 'live');
  if (live.length < R.sessionsMin) return [];
  const counts = new Map<DayPart, number>();
  for (const { startedAt } of live) {
    const part = dayPartOf(localMinuteOf(startedAt, timeZone));
    counts.set(part, (counts.get(part) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count / live.length >= R.sessionsShare)
    .map(([part]): MemoryPattern => ({
      kind: 'training_time',
      key: `training_time:${part}`,
      part,
    }));
}

/** A pointer to "Mi semana": only while a strength activity has no days there. */
function trainingDays(
  sessions: MemoryPatternInput['workouts'],
  activities: MemoryPatternInput['activities'],
): MemoryPattern[] {
  if (!activities.some((a) => a.kind === 'strength' && a.days.length === 0)) return [];
  const dates = new Set(sessions.filter((w) => w.kind === 'gym').map((w) => w.localDate));
  const weeks = new Map<number, number>();
  for (const date of dates) weeks.set(isoWeekday(date), (weeks.get(isoWeekday(date)) ?? 0) + 1);
  const weekdays = [...weeks]
    .filter(([, count]) => count >= MEMORY_PATTERN_RULES.weekdayWeeks)
    .map(([weekday]) => weekday)
    .sort((a, b) => a - b);
  if (weekdays.length === 0) return [];
  return [{ kind: 'training_days', key: `training_days:${weekdays.join('-')}`, weekdays }];
}

/** The habits of the last 28 days not decided yet: the same logs always give the same list (AC5). */
export function memoryPatterns(input: MemoryPatternInput): MemoryPattern[] {
  const from = addDays(input.today, -(MEMORY_LIMITS.patternDays - 1));
  const inWindow = (date: string) => date >= from && date <= input.today;
  const sessions = input.workouts.filter((w) => inWindow(w.localDate));
  return [
    ...usualFoods(input, inWindow),
    ...trainingTime(sessions, input.timeZone),
    ...trainingDays(sessions, input.activities),
  ].filter((pattern) => !input.decided.has(pattern.key));
}
