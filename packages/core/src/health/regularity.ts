import type { HealthMetricsDay, WorkPattern } from '@pt/contracts';
import { asksShift } from '../checkin/checkin';
import type { SleepNight } from '../checkin/sleep-history';
import { daysBetween, localMinuteOf } from '../dates';

/** Rules of the regularity and of last night (spec 041 AC5, AC8; PROVISIONAL until the review). */
export const SLEEP_REGULARITY = {
  days: 14,
  minNights: 7,
  /** The watch is not exact to the minute: times and changes are told in steps of 5 min. */
  stepMinutes: 5,
  /** The night shown as the latest: today's or one of the two days before. */
  recentDays: 3,
} as const;

const DAY = 24 * 60;

/** From `a` to `b` the short way round the clock: 23:50 to 00:10 is 20. */
function clockOffset(a: number, b: number): number {
  const ahead = (((b - a) % DAY) + DAY) % DAY;
  return ahead > DAY / 2 ? ahead - DAY : ahead;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const inSteps = (minutes: number) =>
  Math.round(minutes / SLEEP_REGULARITY.stepMinutes) * SLEEP_REGULARITY.stepMinutes;

export interface UsualTime {
  /** Minutes after midnight. */
  minute: number;
  /** How far from it a night usually falls. */
  variesMinutes: number;
}

/** The median time and the median distance to it, both on the clock. */
function usualTime(minutes: readonly number[]): UsualTime {
  // The time nearest to all the others is the zero, so midnight does not cut the list in two.
  const far = (from: number) => minutes.reduce((s, m) => s + Math.abs(clockOffset(from, m)), 0);
  const zero = minutes.reduce((best, m) => (far(m) < far(best) ? m : best));
  const offsets = minutes.map((m) => clockOffset(zero, m));
  const middle = median(offsets);
  return {
    minute: (inSteps(zero + middle) + DAY) % DAY,
    variesMinutes: inSteps(median(offsets.map((o) => Math.abs(o - middle)))),
  };
}

export type SleepRegularity =
  { kind: 'missing'; nights: number } | { kind: 'known'; asleep: UsualTime; awake: UsualTime };

/**
 * When the user usually falls asleep and wakes up, from the nights with times of the last 14 days (AC8), or
 * how many nights are missing. Null for shift and irregular workers: their usual time says nothing (AC9).
 * `timeZone` is for tests; the app uses the device's.
 */
export function sleepRegularity(
  days: readonly Pick<HealthMetricsDay, 'localDate' | 'night'>[],
  today: string,
  workPattern: WorkPattern | null,
  timeZone?: string,
): SleepRegularity | null {
  if (asksShift(workPattern)) return null;
  const nights = days.flatMap(({ localDate, night }) => {
    const age = daysBetween(localDate, today);
    return night && age >= 0 && age < SLEEP_REGULARITY.days ? [night] : [];
  });
  if (nights.length < SLEEP_REGULARITY.minNights) {
    return { kind: 'missing', nights: SLEEP_REGULARITY.minNights - nights.length };
  }
  return {
    kind: 'known',
    asleep: usualTime(nights.map((n) => localMinuteOf(n.startedAt, timeZone))),
    awake: usualTime(nights.map((n) => localMinuteOf(n.endedAt, timeZone))),
  };
}

/** The night the card shows: today's, or the newest of the two days before, told with its date (AC5). */
export function latestNight(nights: readonly SleepNight[], today: string): SleepNight | null {
  const recent = nights.filter((n) => {
    const age = daysBetween(n.localDate, today);
    return age >= 0 && age < SLEEP_REGULARITY.recentDays;
  });
  return recent.sort((a, b) => b.localDate.localeCompare(a.localDate))[0] ?? null;
}
