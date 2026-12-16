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
import { doneBefore, liveBestsBefore, type LiveSession } from './session';
import {
  effectiveStatus,
  isPlausible,
  leagueOf,
  leagueRank,
  overallOf,
  sortLifts,
  tablePercentile,
  type StandingProfile,
} from './standing';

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
  /** "Ahora superas al 68 % …" (AC3); null without comparisons, a percentile, or after a drop. */
  percentile: Percentile | null;
  /** "de los hombres" / "de las mujeres"; null with no percentile. */
  group: StrengthGroup | null;
  approximate: boolean;
  /** "¡Subes a Oro!": the new league of the lift and of "Tu liga", null where it did not rise. */
  rise: { lift: League | null; overall: League | null };
}

/** What the device knows to place a set offline (AC15). */
export interface DeviceContext {
  /** The user's day. */
  today: string;
  /** The cached profile: its flags are read again (M3 of the domain review). */
  profile: StandingProfile;
  /**
   * The body weight now, picked as the server does: `bodyWeightOn(weights, today)`, else the profile
   * weight.
   */
  bodyWeightKg: number;
}

/** The lift of a cached standing, only while comparisons are on for the device too (M3). */
function liftOf(
  standing: StrengthStandingResponse | null,
  exerciseId: string,
  context: DeviceContext,
): StrengthLiftStanding | null {
  if (standing === null) return null;
  const status = effectiveStatus({
    standing,
    profile: context.profile,
    bodyWeightKg: context.bodyWeightKg,
    today: context.today,
  });
  if (status !== 'on') return null;
  return standing.lifts.find((l) => l.exerciseId === exerciseId) ?? null;
}

type SetOutcome =
  { kind: 'unchanged' } | { kind: 'implausible' } | { kind: 'raised'; lift: StrengthLiftStanding };

/**
 * A set against a lift's cached standing, as the server would rank it (AC6): it becomes the ranking set
 * only with a higher estimated 1RM from 1–10 reps (M2: a lower body weight alone never raises it); its
 * ratio uses today's body weight and its percentile the cached table. A set above the plausibility
 * bound changes nothing (M1).
 */
function placeSet(lift: StrengthLiftStanding, set: SetValues, context: DeviceContext): SetOutcome {
  if (set.weightKg === null || set.reps === null || lift.table === null)
    return { kind: 'unchanged' };
  if (set.reps < STRENGTH_LIMITS.rankingRepsMin || set.reps > STRENGTH_LIMITS.rankingRepsMax) {
    return { kind: 'unchanged' };
  }
  const e1rm = estimatedOneRepMax(set.weightKg, set.reps);
  if (e1rm === null || e1rm <= lift.bestE1rmKg) return { kind: 'unchanged' };
  const ratio = roundTo(e1rm / context.bodyWeightKg, 2);
  if (!isPlausible(ratio, lift.maxRatio)) return { kind: 'implausible' };
  const percentile = tablePercentile(ratio, lift.table);
  return {
    kind: 'raised',
    lift: {
      ...lift,
      bestE1rmKg: e1rm,
      bestDate: context.today,
      bestSet: { weightKg: set.weightKg, reps: set.reps },
      bodyWeightKg: context.bodyWeightKg,
      ratio,
      percentile,
      league: leagueOf(percentile.value),
      reason: null,
    },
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
 * comparisons on, the percentile from the cached table and a league rise of the lift or of "Tu liga".
 * The app never announces a drop: a lower percentile (a heavier body weight) shows no line. A set
 * above the plausibility bound shows no line and raises nothing. Null when there is nothing to
 * celebrate. `before` holds the bests before this set (the session's earlier sets included).
 */
export function recordCelebration(input: {
  exerciseId: string;
  tracking: ExerciseTracking;
  before: PersonalBests;
  set: SetValues;
  standing: StrengthStandingResponse | null;
  celebrated: ReadonlySet<string>;
  context: DeviceContext;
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
  const bare: RecordCelebration = {
    exerciseId: input.exerciseId,
    records,
    percentile: null,
    group: null,
    approximate: false,
    rise: { lift: null, overall: null },
  };
  const lift = liftOf(input.standing, input.exerciseId, input.context);
  if (lift === null || input.standing === null) return bare;
  const outcome = placeSet(lift, input.set, input.context);
  if (outcome.kind === 'implausible') return { ...bare, approximate: lift.approximate };
  let percentile = lift.percentile;
  let rise = bare.rise;
  if (outcome.kind === 'raised') {
    const next = outcome.lift;
    const dropped = lift.percentile !== null && next.percentile!.value < lift.percentile.value;
    percentile = dropped ? null : next.percentile;
    rise = {
      lift: rose(lift.league, next.league),
      overall: rose(
        input.standing.overall?.league ?? null,
        withLift(input.standing, next).overall?.league ?? null,
      ),
    };
  }
  return {
    ...bare,
    percentile,
    group: percentile === null ? null : input.standing.group,
    approximate: lift.approximate,
    rise,
  };
}

/**
 * AC1, AC2: what a set just completed in a live session celebrates. It is compared with the exercise's
 * bests before the session and the sets of it completed before (spec 009 AC10); an exercise never done
 * before celebrates nothing in its first session, and an exercise in `session.celebrated` nothing more
 * (once per exercise and session, on any of its cards: mark it with `markCelebrated`).
 */
export function liveCelebration(input: {
  session: LiveSession;
  uid: string;
  setId: string;
  standing: StrengthStandingResponse | null;
  context: DeviceContext;
}): RecordCelebration | null {
  const { session } = input;
  if (session.mode !== 'live') return null;
  const exercise = session.exercises.find((e) => e.uid === input.uid);
  const set = exercise?.sets.find((s) => s.id === input.setId);
  if (!exercise || !set?.completedAt || !doneBefore(exercise)) return null;
  return recordCelebration({
    exerciseId: exercise.exerciseId,
    tracking: exercise.tracking,
    before: liveBestsBefore(exercise, input.setId, session.localDate),
    set: set.values,
    standing: input.standing,
    celebrated: new Set(session.celebrated ?? []),
    context: input.context,
  });
}

/**
 * AC15: the cached standing after a completed set on the device (call it for every set: a set can beat
 * the 12-month best without beating the all-time one): the lift's best, ratio, percentile and league,
 * and "Tu liga", as the server will compute them. The same object when nothing changes (comparisons
 * off, a lift without a table, a set that does not raise the ranking, a set above the bound).
 */
export function standingWithRecord(
  standing: StrengthStandingResponse,
  record: { exerciseId: string; set: SetValues },
  context: DeviceContext,
): StrengthStandingResponse {
  const lift = liftOf(standing, record.exerciseId, context);
  if (lift === null) return standing;
  const outcome = placeSet(lift, record.set, context);
  return outcome.kind === 'raised' ? withLift(standing, outcome.lift) : standing;
}

export interface WorkoutRecord {
  exerciseId: string;
  label: string;
  kind: WeightBest;
  value: number;
}

/**
 * AC4: the records of the workouts saved at once after the fact, from a sentence or from a voice
 * command: one per weight exercise done before whose bests they beat (the heaviest weight first, else
 * the estimated 1RM), in the order the exercises first appear. An exercise on several cards, or in
 * several workouts, is one record. `stats` are the exercise stats before the save.
 */
export function workoutRecords(
  stats: readonly ExerciseStats[],
  workouts: readonly Pick<Workout, 'exercises'>[],
): WorkoutRecord[] {
  const bestsOf = new Map(stats.map((s) => [s.exerciseId, s.bests]));
  const beatenOf = new Map<string, { label: string; beaten: Map<WeightBest, number> }>();
  for (const exercise of workouts.flatMap((w) => w.exercises)) {
    if (exercise.exerciseId === null || exercise.tracking !== 'weight_reps') continue;
    const bests = bestsOf.get(exercise.exerciseId);
    if (!bests) continue;
    const entry = beatenOf.get(exercise.exerciseId) ?? {
      label: exercise.label,
      beaten: new Map<WeightBest, number>(),
    };
    beatenOf.set(exercise.exerciseId, entry);
    for (const set of exercise.sets) {
      for (const record of newBests(set, exercise.tracking, bests)) {
        if (record.kind !== 'heaviestKg' && record.kind !== 'oneRepMaxKg') continue;
        entry.beaten.set(record.kind, Math.max(entry.beaten.get(record.kind) ?? 0, record.value));
      }
    }
  }
  const records: WorkoutRecord[] = [];
  for (const [exerciseId, { label, beaten }] of beatenOf) {
    const kind: WeightBest | null = beaten.has('heaviestKg')
      ? 'heaviestKg'
      : beaten.has('oneRepMaxKg')
        ? 'oneRepMaxKg'
        : null;
    if (kind !== null) records.push({ exerciseId, label, kind, value: beaten.get(kind)! });
  }
  return records;
}
