import {
  COACH_STATS_RULES,
  FEEDBACK_LIMITS,
  MUSCLE_GROUPS,
  REVIEW_RULES,
  type Exercise,
  type ExerciseTracking,
  type GetUserStatsInput,
  type Locale,
  type MealItem,
  type MuscleGroup,
  type PersonalBests,
  type SafetyFlag,
  type SetValues,
  type Targets,
  type Units,
  type UserStats,
  type Workout,
} from '@pt/contracts';
import { assistantWeight } from '../assistant/context';
import { latestPerDay, type CheckinPoint } from '../checkin/checkin';
import { addDays, daysBetween, weekStartOf } from '../dates';
import { dailyTotals } from '../food/nutrition';
import { estimatedOneRepMax } from '../training/bests';
import { weeklyMuscleSets } from '../training/program-ai';
import { exerciseName, searchExercises } from '../training/search';
import { kgToLb, roundTo } from '../units';
import { WEIGHT_TREND_RULES, weightTrend, type WeightPoint } from '../weight/trend';
import { coachOffered } from './offered';

/**
 * What `get_user_stats` answers (spec 033 AC6, AC7): rows per ISO week of the user's local dates, oldest
 * first, and the first and last blocks of weeks compared, so the model never computes. No day, meal, food
 * name or note. Averages are rounded before they are subtracted: the difference is the one a person gets
 * from the numbers shown. Provisional thresholds.
 */

export interface CoachStatsInput {
  /** The user's local date. */
  today: string;
  locale: Locale;
  units: Units;
  flags: readonly SafetyFlag[];
  /** The logs from `coachStatsFrom(today)`, in any order. */
  mealItems: readonly Pick<MealItem, 'localDate' | 'mealType' | 'nutrients'>[];
  workouts: readonly Pick<Workout, 'localDate' | 'minutes' | 'sessionRpe' | 'exercises'>[];
  weights: readonly WeightPoint[];
  checkins: readonly Pick<CheckinPoint, 'localDate' | 'sleepMinutes' | 'stress' | 'recordedAt'>[];
  targets: Pick<Targets, 'kcal' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG'> | null;
  /** The catalog and the user's own exercises. */
  catalog: readonly Exercise[];
  /** The bests over the whole history (`buildExerciseStats`), for the exercises ever done. */
  bests: readonly { exerciseId: string; bests: Pick<PersonalBests, 'oneRepMaxKg'> }[];
}

type Stats<T extends UserStats['topic']> = Extract<UserStats, { topic: T }>;

/** The first day of the logs `coachStats` may read. */
export const coachStatsFrom = (today: string): string =>
  addDays(weekStartOf(today), -7 * (COACH_STATS_RULES.weeksMax - 1));

interface Week {
  weekStart: string;
  current: boolean;
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

interface Usable<T> {
  weekStart: string;
  value: T;
}

/** The first and the last blocks of the usable weeks: equal, up to `blockWeeks`, never overlapping. */
function blocks<T>(usable: readonly Usable<T>[]) {
  if (usable.length < COACH_STATS_RULES.minWeeks) return null;
  const size = Math.min(COACH_STATS_RULES.blockWeeks, Math.floor(usable.length / 2));
  const first = usable.slice(0, size);
  const last = usable.slice(-size);
  const origin = first[0]!.weekStart;
  const middle = (block: readonly Usable<T>[]) =>
    mean(block.map((week) => daysBetween(origin, week.weekStart) / 7));
  return {
    span: { blockWeeks: size, weeksApart: roundTo(middle(last) - middle(first), 1) },
    first: first.map((week) => week.value),
    last: last.map((week) => week.value),
  };
}

const byWeek = <T extends { localDate: string }>(rows: readonly T[], today: string) => {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    if (row.localDate > today) continue;
    const start = weekStartOf(row.localDate);
    map.set(start, [...(map.get(start) ?? []), row]);
  }
  return map;
};

// ── Food ──────────────────────────────────────────────────────────────────────────────────────────

type FoodStats = Stats<'food'>;
type CoachNutrients = NonNullable<FoodStats['currentTargets']>;
const NUTRIENTS = ['kcal', 'proteinG', 'carbsG', 'fatG', 'fiberG'] as const;

const nutrients = (
  of: (key: (typeof NUTRIENTS)[number]) => number,
  fiberKnown = true,
): CoachNutrients => ({
  kcal: Math.round(of('kcal')),
  proteinG: Math.round(of('proteinG')),
  carbsG: Math.round(of('carbsG')),
  fatG: Math.round(of('fatG')),
  fiberG: fiberKnown ? Math.round(of('fiberG')) : null,
});

/** A minor or a low BMI gets no logged kcal nor weight history (AC7): no talk of eating less. */
const noWeightTalk = (flags: readonly SafetyFlag[]) =>
  flags.some((f) => f === 'teen_limited' || f === 'low_bmi' || f === 'low_target_bmi');

type LoggedItem = CoachStatsInput['mealItems'][number];

/** The days logged in full, by the rule of the daily note (spec 008 AC5): a forgotten meal is not a fast. */
export function fullDays<T extends LoggedItem>(
  items: readonly T[],
  targetKcal: number | null,
): T[][] {
  const byDay = new Map<string, T[]>();
  for (const item of items) {
    byDay.set(item.localDate, [...(byDay.get(item.localDate) ?? []), item]);
  }
  return [...byDay.values()].filter(
    (day) =>
      new Set(day.map((item) => item.mealType)).size >= FEEDBACK_LIMITS.incompleteMealsMin &&
      dailyTotals(day).kcal >= FEEDBACK_LIMITS.incompleteKcalRatio * (targetKcal ?? 0),
  );
}

/** Whether enough of the energy comes from foods with a fibre value (spec 008). */
function fiberKnown(items: readonly LoggedItem[]): boolean {
  const unknown = dailyTotals(items.filter((item) => item.nutrients.fiberG === null)).kcal;
  return unknown <= FEEDBACK_LIMITS.fiberUnknownKcalRatio * dailyTotals(items).kcal;
}

function foodStats(weeks: readonly Week[], input: CoachStatsInput): FoodStats {
  const { targets } = input;
  // Today is not finished: at noon it would read as a day of eating little.
  const logs = byWeek(
    input.mealItems.filter((item) => item.localDate !== input.today),
    input.today,
  );
  const rows = weeks.map((week) => {
    const full = fullDays(logs.get(week.weekStart) ?? [], targets?.kcal ?? null);
    const items = full.flat();
    const totals = dailyTotals(items);
    const complete = full.length >= COACH_STATS_RULES.fullFoodDays;
    return {
      ...week,
      daysLogged: full.length,
      complete,
      average: complete
        ? nutrients((key) => (totals[key] ?? 0) / full.length, fiberKnown(items))
        : null,
    };
  });
  const pair = blocks(
    rows.flatMap((r) => (r.average ? [{ weekStart: r.weekStart, value: r.average }] : [])),
  );
  if (!pair) {
    return {
      topic: 'food',
      status: 'not_enough',
      weeks: [],
      currentTargets: null,
      comparison: null,
    };
  }
  const average = (block: readonly CoachNutrients[]) =>
    nutrients(
      (key) => mean(block.map((n) => n[key] ?? 0)),
      block.every((n) => n.fiberG !== null),
    );
  const first = average(pair.first);
  const last = average(pair.last);
  const change = nutrients(
    (key) => (last[key] ?? 0) - (first[key] ?? 0),
    first.fiberG !== null && last.fiberG !== null,
  );
  const hideKcal = noWeightTalk(input.flags);
  const shown = (n: CoachNutrients) => (hideKcal ? { ...n, kcal: null } : n);
  return {
    topic: 'food',
    status: 'ok',
    weeks: rows.map((r) => ({ ...r, average: r.average && shown(r.average) })),
    currentTargets: targets === null ? null : nutrients((key) => targets[key] ?? 0),
    comparison: {
      ...pair.span,
      first: shown(first),
      last: shown(last),
      change: shown(change),
    },
  };
}

// ── Weight ────────────────────────────────────────────────────────────────────────────────────────

/** Two values in the user's units with their difference. */
function weightChange(firstKg: number, lastKg: number, units: Units) {
  const first = assistantWeight(firstKg, units);
  const last = assistantWeight(lastKg, units);
  return {
    first,
    last,
    change: { value: roundTo(last.value - first.value, 1), unit: first.unit },
  };
}

function weightStats(weeks: readonly Week[], input: CoachStatsInput): Stats<'weight'> {
  const { units } = input;
  const logs = byWeek(input.weights, input.today);
  // The app's own rule (spec 003 AC15): fewer readings make no average.
  const rows = weeks.map((week) => {
    const perDay = new Map((logs.get(week.weekStart) ?? []).map((w) => [w.localDate, w.weightKg]));
    const kg = perDay.size >= WEIGHT_TREND_RULES.minEntries ? mean([...perDay.values()]) : null;
    return { week, kg };
  });
  const pair = blocks(
    rows.flatMap(({ week, kg }) => (kg === null ? [] : [{ weekStart: week.weekStart, value: kg }])),
  );
  const { fastLoss } = weightTrend(input.weights, input.today);
  if (!pair) {
    return { topic: 'weight', status: 'not_enough', weeks: [], comparison: null, fastLoss };
  }
  const compared = weightChange(mean(pair.first), mean(pair.last), units);
  return {
    topic: 'weight',
    status: 'ok',
    weeks: rows.map(({ week, kg }) => ({
      ...week,
      average: kg === null ? null : assistantWeight(kg, units),
    })),
    comparison: {
      ...pair.span,
      ...compared,
      changePerWeek: {
        value: roundTo(compared.change.value / pair.span.weeksApart, 2),
        unit: compared.change.unit,
      },
    },
    fastLoss,
  };
}

// ── Training ──────────────────────────────────────────────────────────────────────────────────────

type StatsWorkout = CoachStatsInput['workouts'][number];

type MuscleSets = Partial<Record<MuscleGroup, number>>;

/**
 * The average sets per muscle of a block of weeks, counted as the AI program does (spec 030), and the sets
 * that count for no muscle: without them a low number would look like little training.
 */
function blockSets(
  block: readonly (readonly StatsWorkout[])[],
  catalog: ReadonlyMap<string, Exercise>,
): { sets: MuscleSets; uncounted: number } {
  let uncounted = 0;
  const sessions = block.flat().map((w) =>
    w.exercises.flatMap((e) => {
      const exercise = e.exerciseId === null ? undefined : catalog.get(e.exerciseId);
      if (e.tracking === 'distance_duration') return [];
      if (exercise?.category === 'cardio' || exercise?.category === 'mobility') return [];
      const { primaryMuscles = [], secondaryMuscles = [] } = exercise ?? {};
      if (!primaryMuscles.some((m) => m !== 'full_body')) {
        uncounted += e.sets.length;
        return [];
      }
      return [{ primaryMuscles, secondaryMuscles, sets: e.sets.length }];
    }),
  );
  const totals = weeklyMuscleSets(
    sessions,
    sessions.map(() => 1),
  );
  const sets: MuscleSets = {};
  for (const muscle of MUSCLE_GROUPS) {
    sets[muscle] = roundTo((totals[muscle] ?? 0) / block.length, 1);
  }
  return { sets, uncounted };
}

const NO_TRAINING = {
  topic: 'training' as const,
  weeks: [],
  comparison: null,
  muscles: [],
  uncountedSets: 0,
  topExercises: [],
};

/** Names of the exercises in most sessions; ties keep the alphabetical order. */
function topExercises(
  workouts: CoachStatsInput['workouts'],
  catalog: ReadonlyMap<string, CoachStatsInput['catalog'][number]>,
  locale: CoachStatsInput['locale'],
): string[] {
  const sessions = new Map<string, number>();
  for (const workout of workouts) {
    for (const id of new Set(workout.exercises.map((e) => e.exerciseId))) {
      if (id !== null) sessions.set(id, (sessions.get(id) ?? 0) + 1);
    }
  }
  return [...sessions]
    .flatMap(([id, count]) => {
      const exercise = catalog.get(id);
      return exercise ? [{ name: exerciseName(exercise, locale), count }] : [];
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale))
    .slice(0, COACH_STATS_RULES.topExercises)
    .map((e) => e.name);
}

function trainingStats(weeks: readonly Week[], input: CoachStatsInput): Stats<'training'> {
  const logs = byWeek(input.workouts, input.today);
  const rows = weeks.map((week) => {
    const workouts = logs.get(week.weekStart) ?? [];
    const efforts = workouts.flatMap((w) => (w.sessionRpe === null ? [] : [w.sessionRpe]));
    return {
      week,
      workouts,
      minutes: workouts.reduce((sum, w) => sum + w.minutes, 0),
      meanRpe: efforts.length === 0 ? null : roundTo(mean(efforts), 1),
    };
  });
  // The weeks before the first workout are before the log, not weeks without training; the week in
  // course has unfinished totals.
  const firstWeek = [...logs.keys()].sort()[0];
  const since = rows.filter((r) => firstWeek !== undefined && r.week.weekStart >= firstWeek);
  const pair = blocks(
    since.filter((r) => !r.week.current).map((r) => ({ weekStart: r.week.weekStart, value: r })),
  );
  if (!pair) {
    return { ...NO_TRAINING, status: 'not_enough' };
  }
  const average = (block: typeof rows) => ({
    workouts: roundTo(mean(block.map((r) => r.workouts.length)), 1),
    minutes: Math.round(mean(block.map((r) => r.minutes))),
  });
  const first = average(pair.first);
  const last = average(pair.last);
  const catalog = new Map(input.catalog.map((e) => [e.id, e]));
  const before = blockSets(
    pair.first.map((r) => r.workouts),
    catalog,
  );
  const after = blockSets(
    pair.last.map((r) => r.workouts),
    catalog,
  );
  return {
    topic: 'training',
    status: 'ok',
    weeks: since.map(({ week, workouts, minutes, meanRpe }) => ({
      ...week,
      workouts: workouts.length,
      minutes,
      meanRpe,
    })),
    comparison: {
      ...pair.span,
      first,
      last,
      change: {
        workouts: roundTo(last.workouts - first.workouts, 1),
        minutes: last.minutes - first.minutes,
      },
    },
    // A muscle without sets stays, with its zeros: it is what the question is about.
    muscles: MUSCLE_GROUPS.filter((muscle) => muscle !== 'full_body').map((muscle) => {
      const firstSets = before.sets[muscle] ?? 0;
      const lastSets = after.sets[muscle] ?? 0;
      return { muscle, firstSets, lastSets, change: roundTo(lastSets - firstSets, 1) };
    }),
    uncountedSets: before.uncounted + after.uncounted,
    topExercises: topExercises(
      since.flatMap((r) => r.workouts),
      catalog,
      input.locale,
    ),
  };
}

// ── Sleep and stress ──────────────────────────────────────────────────────────────────────────────

function sleepStats(weeks: readonly Week[], input: CoachStatsInput): Stats<'sleep'> {
  const logs = byWeek(latestPerDay(input.checkins), input.today);
  const rows = weeks.map((week) => {
    const checkins = logs.get(week.weekStart) ?? [];
    const nights = checkins.flatMap((c) => (c.sleepMinutes === null ? [] : [c.sleepMinutes]));
    return {
      ...week,
      nights: nights.length,
      averageMinutes: nights.length === 0 ? null : Math.round(mean(nights)),
      poorSleepDays: nights.filter((minutes) => minutes < REVIEW_RULES.poorSleepMinutes).length,
      highStressDays: checkins.filter((c) => c.stress === 'high').length,
    };
  });
  const pair = blocks(
    rows.flatMap((r) =>
      r.nights >= COACH_STATS_RULES.minNights && r.averageMinutes !== null
        ? [{ weekStart: r.weekStart, value: r.averageMinutes }]
        : [],
    ),
  );
  if (!pair) return { topic: 'sleep', status: 'not_enough', weeks: [], comparison: null };
  const first = Math.round(mean(pair.first));
  const last = Math.round(mean(pair.last));
  return {
    topic: 'sleep',
    status: 'ok',
    weeks: rows,
    comparison: {
      ...pair.span,
      first: { averageMinutes: first },
      last: { averageMinutes: last },
      change: { averageMinutes: last - first },
    },
  };
}

// ── One exercise ──────────────────────────────────────────────────────────────────────────────────

const oneRepMaxOf = (set: SetValues) =>
  set.weightKg === null || set.reps === null ? null : estimatedOneRepMax(set.weightKg, set.reps);

/**
 * The best set of a week, as the exercise is tracked. With weight, by Epley without its 12-rep limit: only
 * an order, never shown, so 20 kg × 10 of a warm-up does not beat 60 kg × 15.
 */
function bestSet<T extends SetValues>(sets: readonly T[], tracking: ExerciseTracking): T | null {
  const score = (s: T): [number, number] => {
    const weight = s.weightKg ?? 0;
    const reps = s.reps ?? 0;
    if (tracking === 'weight_reps') return [weight * (1 + reps / 30), reps];
    return tracking === 'reps' ? [reps, weight] : [s.durationS ?? 0, weight];
  };
  return sets.reduce<T | null>((best, set) => {
    if (best === null) return set;
    const [a, a2] = score(set);
    const [b, b2] = score(best);
    return a > b || (a === b && a2 > b2) ? set : best;
  }, null);
}

/** A plate weight as logged: two decimals in kg (61.25), one in lb. */
const setWeight = (kg: number, units: Units) =>
  units === 'metric'
    ? { value: roundTo(kg, 2), unit: 'kg' as const }
    : { value: roundTo(kgToLb(kg), 1), unit: 'lb' as const };

function exerciseStats(
  asked: string,
  weeks: readonly Week[],
  input: CoachStatsInput,
): Stats<'exercise'> {
  const { units, locale } = input;
  const empty = { topic: 'exercise' as const, weeks: [], comparison: null };
  const done = new Set([
    ...input.bests.map((b) => b.exerciseId),
    ...input.workouts.flatMap((w) => w.exercises.map((e) => e.exerciseId)),
  ]);
  const logged = input.catalog.filter((e) => done.has(e.id));
  const [id] = searchExercises(logged, asked, locale, 1);
  const exercise = logged.find((e) => e.id === id);
  if (!exercise) return { ...empty, status: 'not_available', name: null, recordOneRepMax: null };

  const logs = byWeek(input.workouts, input.today);
  const rows = weeks.map((week) => {
    const sessions = (logs.get(week.weekStart) ?? []).flatMap((w) => {
      const sets = w.exercises.filter((e) => e.exerciseId === exercise.id).flatMap((e) => e.sets);
      return sets.length > 0 ? [sets] : [];
    });
    const sets = sessions.flat();
    // The extra weight of a bodyweight exercise is not a one-rep max (spec 009 AC14).
    const maxes =
      exercise.tracking === 'weight_reps'
        ? sets.map(oneRepMaxOf).filter((v): v is number => v !== null)
        : [];
    return {
      week,
      sessions: sessions.length,
      best: bestSet(sets, exercise.tracking),
      oneRepMax: maxes.length === 0 ? null : Math.max(...maxes),
    };
  });
  const name = exerciseName(exercise, locale);
  const record = Math.max(
    input.bests.find((b) => b.exerciseId === exercise.id)?.bests.oneRepMaxKg?.value ?? 0,
    ...rows.map((r) => r.oneRepMax ?? 0),
  );
  const recordOneRepMax = record > 0 ? assistantWeight(record, units) : null;
  if (rows.filter((r) => r.sessions > 0).length < COACH_STATS_RULES.minWeeks) {
    return { ...empty, status: 'not_enough', name, recordOneRepMax };
  }
  const pair = blocks(
    rows.flatMap((r) =>
      r.oneRepMax === null ? [] : [{ weekStart: r.week.weekStart, value: r.oneRepMax }],
    ),
  );
  return {
    topic: 'exercise',
    status: 'ok',
    name,
    weeks: rows.map(({ week, sessions, best, oneRepMax }) => ({
      ...week,
      sessions,
      best:
        best === null
          ? null
          : {
              weight: best.weightKg === null ? null : setWeight(best.weightKg, units),
              reps: best.reps,
              durationS: best.durationS,
            },
      oneRepMax: oneRepMax === null ? null : assistantWeight(oneRepMax, units),
    })),
    comparison: pair && { ...pair.span, ...weightChange(mean(pair.first), mean(pair.last), units) },
    recordOneRepMax,
  };
}

/** A topic this person's profile does not get. */
function hidden(topic: UserStats['topic']): UserStats {
  const none = { status: 'not_available' as const, weeks: [], comparison: null };
  switch (topic) {
    case 'food':
      return { topic, ...none, currentTargets: null };
    case 'weight':
      return { topic, ...none, fastLoss: false };
    case 'training':
      return { ...NO_TRAINING, status: 'not_available' };
    case 'sleep':
      return { topic, ...none };
    case 'exercise':
      return { topic, ...none, name: null, recordOneRepMax: null };
  }
}

/** The weekly summary of one topic (AC6). Hidden parts stay hidden whoever asks (AC7). */
export function coachStats(request: GetUserStatsInput, input: CoachStatsInput): UserStats {
  if (!coachOffered(input.flags)) return hidden(request.topic);
  const { minWeeks, weeksMax } = COACH_STATS_RULES;
  // A shorter request could never have `minWeeks` weeks besides the one in course.
  const count = Math.min(weeksMax, Math.max(minWeeks + 1, request.weeks ?? weeksMax));
  const monday = weekStartOf(input.today);
  const weeks = Array.from({ length: count }, (_, i) => ({
    weekStart: addDays(monday, -7 * (count - 1 - i)),
    current: i === count - 1,
  }));
  switch (request.topic) {
    case 'food':
      return foodStats(weeks, input);
    case 'weight':
      return noWeightTalk(input.flags) ? hidden('weight') : weightStats(weeks, input);
    case 'training':
      return trainingStats(weeks, input);
    case 'sleep':
      return sleepStats(weeks, input);
    case 'exercise':
      return exerciseStats(request.exercise ?? '', weeks, input);
  }
}
