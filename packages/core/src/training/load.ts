import type { SafetyFlag, Workout } from '@pt/contracts';
import { addDays, daysBetween } from '../dates';
import { canRewriteWorkout } from './view';

/**
 * The training load of the last 7 days against the user's own usual week (spec 039 AC13–AC17): minutes ×
 * session effort (1–10). It describes, it never advises more training, and it says nothing about the risk
 * of injury. Every threshold is PROVISIONAL until the professional review.
 */
export const LOAD_RULES = {
  days: 7,
  /** The usual week: the mean of the trained weeks among those before the last 7 days. */
  baseWeeks: 4,
  /** Weeks with a workout, of those, to know what is usual. */
  minBaseWeeks: 3,
  /** Under this ratio: below the usual. */
  below: 0.8,
  /** Over this ratio: above the usual. */
  above: 1.3,
  /** Share of the minutes with an effort, in both periods, to compare by load. */
  effortCoverage: 0.8,
  /** An imported workout is asked about on Today while it is this recent. */
  askDays: 3,
} as const;

/** The days of workouts the load reads. */
export const LOAD_HISTORY_DAYS = LOAD_RULES.days * (LOAD_RULES.baseWeeks + 1);

/** The efforts of the one-tap question (AC17), on the 1–10 scale of spec 009. */
export const EFFORT_CHOICES = [
  { key: 'easy', rpe: 3 },
  { key: 'medium', rpe: 5 },
  { key: 'hard', rpe: 7 },
  { key: 'very_hard', rpe: 9 },
] as const;
export type EffortKey = (typeof EFFORT_CHOICES)[number]['key'];

export type LoadState = 'below' | 'usual' | 'above';

export interface TrainingLoad {
  /** What `days`, `week` and `usual` are in: minutes × effort, or minutes when efforts are missing. */
  basis: 'effort' | 'minutes';
  /** The last 7 days, oldest first. */
  days: { date: string; value: number; minutes: number }[];
  week: number;
  weekMinutes: number;
  /** The mean of the earlier weeks with a workout; null while the usual week is not known. */
  usual: number | null;
  state: LoadState | null;
  /** Workouts of the last 7 days without an effort. */
  weekMissing: number;
  /** Anything logged in the whole window. */
  hasWorkouts: boolean;
}

type LoadWorkout = Pick<Workout, 'localDate' | 'minutes' | 'sessionRpe'>;

const minutesOf = (workouts: readonly LoadWorkout[]) =>
  workouts.reduce((sum, w) => sum + w.minutes, 0);

/** A period without minutes has nothing missing. */
const covered = (workouts: readonly LoadWorkout[]) =>
  minutesOf(workouts.filter((w) => w.sessionRpe !== null)) >=
  LOAD_RULES.effortCoverage * minutesOf(workouts);

export function trainingLoad(workouts: readonly LoadWorkout[], today: string): TrainingLoad {
  const age = (w: LoadWorkout) => daysBetween(w.localDate, today);
  const inWindow = workouts.filter((w) => age(w) >= 0 && age(w) < LOAD_HISTORY_DAYS);
  const recent = inWindow.filter((w) => age(w) < LOAD_RULES.days);
  const earlier = inWindow.filter((w) => age(w) >= LOAD_RULES.days);

  const basis = covered(recent) && covered(earlier) ? 'effort' : 'minutes';
  // By effort, up to a fifth of the minutes may lack one: they count at the period's mean effort, so a
  // missing answer does not look like less training.
  const total = (period: readonly LoadWorkout[]) => {
    const rated = period.filter((w) => w.sessionRpe !== null);
    const mean = rated.length
      ? rated.reduce((sum, w) => sum + w.minutes * w.sessionRpe!, 0) / minutesOf(rated)
      : 0;
    return (w: LoadWorkout) =>
      basis === 'minutes' ? w.minutes : w.minutes * (w.sessionRpe ?? mean);
  };
  const recentValue = total(recent);
  const earlierValue = total(earlier);
  const sum = (list: readonly LoadWorkout[], value: (w: LoadWorkout) => number) =>
    list.reduce((acc, w) => acc + value(w), 0);

  const week = sum(recent, recentValue);
  const weeksTrained = new Set(earlier.map((w) => Math.floor(age(w) / LOAD_RULES.days))).size;
  const usual =
    weeksTrained >= LOAD_RULES.minBaseWeeks
      ? // A week off (or before the first import) is not a usual week: with it, steady training would read
        // as above the usual.
        sum(earlier, earlierValue) / weeksTrained
      : null;
  const ratio = usual ? week / usual : null;
  const state: LoadState | null =
    ratio === null
      ? null
      : ratio < LOAD_RULES.below
        ? 'below'
        : ratio > LOAD_RULES.above
          ? 'above'
          : 'usual';

  return {
    basis,
    days: Array.from({ length: LOAD_RULES.days }, (_, i) => {
      const date = addDays(today, i - (LOAD_RULES.days - 1));
      const ofDay = recent.filter((w) => w.localDate === date);
      return { date, value: Math.round(sum(ofDay, recentValue)), minutes: minutesOf(ofDay) };
    }),
    week: Math.round(week),
    weekMinutes: minutesOf(recent),
    usual: usual === null ? null : Math.round(usual),
    state,
    weekMissing: recent.filter((w) => w.sessionRpe === null).length,
    hasWorkouts: inWindow.length > 0,
  };
}

/**
 * What the load may show (Safety): nothing with an eating-disorder signal, where exercise can be part of
 * it; in pregnancy the minutes without a comparison.
 */
export function loadView(flags: readonly SafetyFlag[]): 'full' | 'minutes' | 'hidden' {
  if (flags.includes('ed_soft_stop')) return 'hidden';
  return flags.includes('pregnancy') ? 'minutes' : 'full';
}

/** The workouts of the load's window without an effort that can still get one, newest first. */
export function workoutsWithoutEffort<
  W extends Pick<Workout, 'localDate' | 'startedAt' | 'sessionRpe' | 'exercises'>,
>(workouts: readonly W[], today: string): W[] {
  return workouts
    .filter((w) => {
      const age = daysBetween(w.localDate, today);
      return w.sessionRpe === null && age >= 0 && age < LOAD_HISTORY_DAYS && canRewriteWorkout(w);
    })
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/**
 * The imported workout Today asks about (AC17): recent, without an effort, not put off. Never when the
 * comparison it serves is not shown (Safety).
 */
export function effortQuestion<
  W extends Pick<
    Workout,
    'id' | 'localDate' | 'startedAt' | 'sessionRpe' | 'exercises' | 'importPlatform'
  >,
>(
  workouts: readonly W[],
  today: string,
  putOff: readonly string[],
  flags: readonly SafetyFlag[],
): W | null {
  if (loadView(flags) !== 'full') return null;
  return (
    workoutsWithoutEffort(workouts, today).find(
      (w) =>
        w.importPlatform !== null &&
        daysBetween(w.localDate, today) < LOAD_RULES.askDays &&
        !putOff.includes(w.id),
    ) ?? null
  );
}
