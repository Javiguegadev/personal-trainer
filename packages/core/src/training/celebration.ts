import {
  STRENGTH_LIMITS,
  type ExerciseStats,
  type ExerciseTracking,
  type League,
  type Percentile,
  type PersonalBests,
  type SetValues,
  type StrengthGroup,
  type StrengthLiftStanding,
  type StrengthStandingResponse,
  type Workout,
} from '@pt/contracts';
import { roundTo } from '../units';
import { estimatedOneRepMax, newBests } from './bests';
import { leagueOf, leagueRank, overallOf, sortLifts, tablePercentile } from './standing';

/** The bests a weight exercise celebrates (AC1). */
type WeightBest = 'heaviestKg' | 'oneRepMaxKg';

export interface CelebrationRecord {
  kind: WeightBest;
  value: number;
  previous: number;
}

export interface RecordCelebration {
  exerciseId: string;
  /** The beaten bests, with the old values ("82,5 kg · antes 80 kg"). */
  records: CelebrationRecord[];
  /** "Ahora superas al 68 % …" (AC3); null without comparisons or a percentile. */
  percentile: Percentile | null;
  /** "de los hombres" / "de las mujeres"; null with no percentile. */
  group: StrengthGroup | null;
  approximate: boolean;
  /** "¡Subes a Oro!": the new league of the lift and of "Tu liga", null where it did not rise. */
  rise: { lift: League | null; overall: League | null };
}

/** The ranking ratio of one set (AC6): from 1–10 reps only, to 0.01. */
function setRatio(set: SetValues, bodyWeightKg: number): number | null {
  if (set.weightKg === null || set.reps === null) return null;
  if (set.reps < STRENGTH_LIMITS.rankingRepsMin || set.reps > STRENGTH_LIMITS.rankingRepsMax) {
    return null;
  }
  const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
  return e1rm === null ? null : roundTo(e1rm / bodyWeightKg, 2);
}

/** The lift of a standing with comparisons on. */
function liftOf(
  standing: StrengthStandingResponse | null,
  exerciseId: string,
): StrengthLiftStanding | null {
  if (standing?.status !== 'on') return null;
  return standing.lifts.find((l) => l.exerciseId === exerciseId) ?? null;
}

/**
 * The lift after a set that raises its ranking ratio, computed from its cached table (AC3, AC15);
 * null when the set does not raise it or the lift has no table. A ratio above the plausibility bound
 * gets no percentile (Safety).
 */
function liftWithSet(
  lift: StrengthLiftStanding,
  set: SetValues,
  localDate: string,
  bodyWeightKg: number,
): StrengthLiftStanding | null {
  const ratio = setRatio(set, bodyWeightKg);
  if (ratio === null || ratio <= lift.ratio || lift.table === null) return null;
  const implausible = lift.maxRatio !== null && ratio > lift.maxRatio;
  const percentile = implausible ? null : tablePercentile(ratio, lift.table);
  return {
    ...lift,
    bestE1rmKg: estimatedOneRepMax(set.weightKg!, set.reps!)!,
    bestDate: localDate,
    bestSet: { weightKg: set.weightKg!, reps: set.reps! },
    bodyWeightKg,
    ratio,
    percentile,
    league: percentile === null ? null : leagueOf(percentile.value),
    reason: implausible ? 'implausible' : null,
  };
}

/** The standing with one lift replaced, sorted again, with "Tu liga" again. */
function withLift(
  standing: StrengthStandingResponse,
  lift: StrengthLiftStanding,
): StrengthStandingResponse {
  const lifts = sortLifts(standing.lifts.map((l) => (l.exerciseId === lift.exerciseId ? lift : l)));
  return { ...standing, lifts, overall: overallOf(lifts) };
}

const rose = (before: League | null, after: League | null): League | null =>
  before !== null && after !== null && leagueRank(after) > leagueRank(before) ? after : null;

/**
 * AC1–AC3, AC5: what a completed set of a live session celebrates: the bests it beats of a weight
 * exercise done before (spec 009 AC10, AC14), once per exercise and session (`celebrated`), and with
 * comparisons on, the new percentile from the cached table and a league rise of the lift or of "Tu
 * liga". Null when there is nothing to celebrate. `before` holds the bests before this set (the
 * session's earlier sets included).
 */
export function recordCelebration(input: {
  exerciseId: string;
  tracking: ExerciseTracking;
  before: PersonalBests;
  set: SetValues;
  standing: StrengthStandingResponse | null;
  /** The user's latest body weight; the lift's own when null. */
  bodyWeightKg: number | null;
  celebrated: ReadonlySet<string>;
}): RecordCelebration | null {
  if (input.tracking !== 'weight_reps' || input.celebrated.has(input.exerciseId)) return null;
  const records: CelebrationRecord[] = [];
  for (const record of newBests(input.set, input.tracking, input.before)) {
    const previous = input.before[record.kind];
    if ((record.kind === 'heaviestKg' || record.kind === 'oneRepMaxKg') && previous) {
      records.push({ kind: record.kind, value: record.value, previous: previous.value });
    }
  }
  if (records.length === 0) return null;
  const none = { lift: null, overall: null };
  const lift = liftOf(input.standing, input.exerciseId);
  if (lift === null || input.standing === null) {
    return {
      exerciseId: input.exerciseId,
      records,
      percentile: null,
      group: null,
      approximate: false,
      rise: none,
    };
  }
  const next = liftWithSet(lift, input.set, 'today', input.bodyWeightKg ?? lift.bodyWeightKg);
  const after = next ?? lift;
  // A record that is not plausible leaves "Tu liga" as it was: dropping the lift must not "raise" it.
  const overall =
    next?.percentile != null ? withLift(input.standing, next).overall : input.standing.overall;
  return {
    exerciseId: input.exerciseId,
    records,
    percentile: after.percentile,
    group: after.percentile === null ? null : input.standing.group,
    approximate: after.approximate,
    rise: {
      lift: rose(lift.league, after.league),
      overall: rose(input.standing.overall?.league ?? null, overall?.league ?? null),
    },
  };
}

/**
 * AC15: the cached standing after a record on the device: the lift's best, ratio, percentile and
 * league, and "Tu liga". The same object when nothing changes (comparisons off, a lift without a table,
 * a set that does not raise the ranking).
 */
export function standingWithRecord(
  standing: StrengthStandingResponse,
  record: { exerciseId: string; set: SetValues; localDate: string; bodyWeightKg: number | null },
): StrengthStandingResponse {
  const lift = liftOf(standing, record.exerciseId);
  if (lift === null) return standing;
  const next = liftWithSet(
    lift,
    record.set,
    record.localDate,
    record.bodyWeightKg ?? lift.bodyWeightKg,
  );
  return next === null ? standing : withLift(standing, next);
}

export interface WorkoutRecord {
  exerciseId: string;
  label: string;
  kind: WeightBest;
  value: number;
}

/**
 * AC4: the records of a workout saved after the fact, from a sentence or from a voice command: one per
 * weight exercise done before whose bests it beats (the heaviest weight first, else the estimated 1RM),
 * in the workout's order. `stats` are the exercise stats before the save.
 */
export function workoutRecords(
  stats: readonly ExerciseStats[],
  workout: Pick<Workout, 'exercises'>,
): WorkoutRecord[] {
  const bestsOf = new Map(stats.map((s) => [s.exerciseId, s.bests]));
  const records: WorkoutRecord[] = [];
  for (const exercise of workout.exercises) {
    if (exercise.exerciseId === null || exercise.tracking !== 'weight_reps') continue;
    const bests = bestsOf.get(exercise.exerciseId);
    if (!bests) continue;
    const beaten = new Map<WeightBest, number>();
    for (const set of exercise.sets) {
      for (const record of newBests(set, exercise.tracking, bests)) {
        if (record.kind !== 'heaviestKg' && record.kind !== 'oneRepMaxKg') continue;
        beaten.set(record.kind, Math.max(beaten.get(record.kind) ?? 0, record.value));
      }
    }
    const kind: WeightBest | null = beaten.has('heaviestKg')
      ? 'heaviestKg'
      : beaten.has('oneRepMaxKg')
        ? 'oneRepMaxKg'
        : null;
    if (kind !== null) {
      records.push({
        exerciseId: exercise.exerciseId,
        label: exercise.label,
        kind,
        value: beaten.get(kind)!,
      });
    }
  }
  return records;
}
