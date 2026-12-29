import type { SafetyFlag, Workout } from '@pt/contracts';
import { addDays, daysBetween, weekDays, weekStartOf } from '../dates';
import { loadView } from './load';

/**
 * The month of the Entreno tab (spec 042 AC5–AC7): what was done, beside the period before. It describes: no
 * goal, no ratio, no better or worse, and a day without training is not a missed day.
 */
export const TRAINING_MONTH = {
  days: 30,
  /** The earlier period is complete when a workout falls in its first days; the log holds both periods. */
  completeWithinDays: 7,
  calendarWeeks: 5,
} as const;

type MonthWorkout = Pick<Workout, 'localDate' | 'minutes'>;

export interface TrainingPeriod {
  workouts: number;
  minutes: number;
  daysTrained: number;
}

function period(workouts: readonly MonthWorkout[]): TrainingPeriod {
  return {
    workouts: workouts.length,
    minutes: workouts.reduce((sum, w) => sum + w.minutes, 0),
    daysTrained: new Set(workouts.map((w) => w.localDate)).size,
  };
}

/**
 * The last 30 days, today included, and the 30 before them. `previous` is null while that period may be
 * incomplete (a new account, a first import of 28 days) and in pregnancy, as with the load. All of it is
 * null with an eating-disorder signal: exercise can be part of it (Safety).
 */
export function trainingMonth(
  workouts: readonly MonthWorkout[],
  today: string,
  flags: readonly SafetyFlag[],
): { current: TrainingPeriod; previous: TrainingPeriod | null } | null {
  const view = loadView(flags);
  if (view === 'hidden') return null;
  const { days, completeWithinDays } = TRAINING_MONTH;
  const age = (w: MonthWorkout) => daysBetween(w.localDate, today);
  const earlier = workouts.filter((w) => age(w) >= days && age(w) < 2 * days);
  const complete = earlier.some((w) => age(w) >= 2 * days - completeWithinDays);
  return {
    current: period(workouts.filter((w) => age(w) >= 0 && age(w) < days)),
    previous: view === 'full' && complete ? period(earlier) : null,
  };
}

export interface CalendarDay {
  date: string;
  trained: boolean;
  isToday: boolean;
  /** After today: it shows no circle. */
  future: boolean;
}

/** The last 5 weeks, Monday first and oldest week first; the last one is this week (AC7). */
export function trainingCalendar(
  workouts: readonly Pick<Workout, 'localDate'>[],
  today: string,
): { weekStart: string; days: CalendarDay[]; daysTrained: number }[] {
  const trained = new Set(workouts.map((w) => w.localDate));
  const { calendarWeeks } = TRAINING_MONTH;
  return Array.from({ length: calendarWeeks }, (_, i) => {
    const weekStart = addDays(weekStartOf(today), (i - calendarWeeks + 1) * 7);
    const days = weekDays(weekStart).map((date) => ({
      date,
      trained: date <= today && trained.has(date),
      isToday: date === today,
      future: date > today,
    }));
    return { weekStart, days, daysTrained: days.filter((d) => d.trained).length };
  });
}
