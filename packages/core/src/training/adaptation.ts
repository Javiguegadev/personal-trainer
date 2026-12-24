import {
  ADAPTATION_RULES,
  DELOAD_CHANGE_ID,
  PROGRAM_AI_BOUNDS,
  type AdaptationChange,
  type AdaptationInputs,
  type AdaptationReason,
  type DeloadWeek,
  type ExerciseStats,
  type Locale,
  type Profile,
  type Program,
  type ProgramExercise,
  type ProgramSession,
  type SafetyFlag,
  type SwapCandidate,
  type TrainingAdaptation,
  type TrainingAdaptationResponse,
  type Units,
  type Workout,
  type WorkoutSet,
} from '@pt/contracts';
import { latestPerDay, type CheckinPoint } from '../checkin/checkin';
import { addDays, daysBetween, weekStartOf } from '../dates';
import { kgToLb, roundTo } from '../units';
import { ACCESS_EQUIPMENT, loadsAreas, type ProgramCatalogEntry } from './injury';
import { pendingNext } from './program';
import { programAgeBand } from './program-ai';
import { setMatchesTracking, stepWeight } from './sets';
import { labelFor, type LoggableExercise } from './write';

/**
 * Adaptive training (spec 031 AC2–AC6, AC10, AC13, AC14), test-first. Each week the logs of a routine
 * give a short list of changes: more or less weight, more reps or time, another exercise after a stall,
 * or one lighter week. It never adds a set, an exercise or a day. Every number is PROVISIONAL
 * (`ADAPTATION_RULES`, professional review).
 */

const R = ADAPTATION_RULES;

export type AdaptationWorkout = Pick<
  Workout,
  'localDate' | 'startedAt' | 'kind' | 'sessionRpe' | 'programSessionId' | 'exercises'
>;

export interface TrainingAdaptationInput {
  /** The Monday of the reviewed week (`adaptationWeek`). */
  weekStart: string;
  /** The user's local date. */
  today: string;
  profile: Pick<
    Profile,
    | 'birthDate'
    | 'safetyFlags'
    | 'units'
    | 'plannedActivities'
    | 'injuryAreas'
    | 'equipmentAccess'
    | 'trainingExperience'
  >;
  program: Pick<Program, 'id' | 'sessions'>;
  /** The live workouts from `adaptationWindowStart` to today, in any order. */
  workouts: readonly AdaptationWorkout[];
  checkins: readonly CheckinPoint[];
  /** The catalog and the user's own exercises, with their muscles and areas. */
  catalog: readonly ProgramCatalogEntry[];
  /** The planned gym sessions of the last `fewSessionsWeeks` weeks to the reviewed Sunday. */
  plannedSessions: number;
  /** The accepted lighter weeks, in any order. */
  deloads: readonly DeloadWeek[];
  /** The proposal before this one. */
  previous: Pick<TrainingAdaptation, 'weekStart' | 'inputs'> | null;
}

/** A proposal before it is stored. */
export type AdaptationDraft = Pick<
  TrainingAdaptation,
  'weekStart' | 'programId' | 'changes' | 'reasons' | 'inputs' | 'rulesVersion'
> & { status: 'proposed' | 'no_change' };

/** The week to review on `today`: the last complete one. */
export const adaptationWeek = (today: string): string => addDays(weekStartOf(today), -7);

/** The first day of the logs the rules read. */
export const adaptationWindowStart = (weekStart: string): string =>
  addDays(weekStart, -7 * (R.windowWeeks - 1));

/** AC15: never with pregnancy or an eating-disorder signal. */
export const adaptationOffered = (flags: readonly SafetyFlag[]): boolean =>
  !flags.includes('pregnancy') && !flags.includes('ed_soft_stop');

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

const within = (date: string, from: string, to: string) => date >= from && date <= to;

// ── What the logs say of an exercise ─────────────────────────────────────────────────────────────

interface Target {
  exercise: ProgramExercise & { exerciseId: string };
  /** Sets asked by each routine session that has it. */
  setsBySession: ReadonlyMap<string, number>;
  /** The two sessions of the routine that have it ask for different reps or times. */
  mixed: boolean;
}

/** The routine's exercises, once each, in routine order (Safety: the same one in two sessions). */
function targetsOf(sessions: readonly ProgramSession[]): Target[] {
  const targets = new Map<string, Target & { setsBySession: Map<string, number> }>();
  for (const session of sessions) {
    for (const e of session.exercises) {
      if (e.exerciseId === null) continue;
      const seen = targets.get(e.exerciseId);
      if (!seen) {
        targets.set(e.exerciseId, {
          exercise: { ...e, exerciseId: e.exerciseId },
          setsBySession: new Map([[session.id, e.sets]]),
          mixed: false,
        });
        continue;
      }
      seen.setsBySession.set(session.id, Math.max(e.sets, seen.setsBySession.get(session.id) ?? 0));
      seen.mixed ||=
        e.repsMin !== seen.exercise.repsMin ||
        e.repsMax !== seen.exercise.repsMax ||
        e.durationS !== seen.exercise.durationS;
    }
  }
  return [...targets.values()];
}

/** One logged session of an exercise: its working sets, the heaviest as many as the routine asks. */
interface Performance {
  localDate: string;
  startedAt: string;
  rpe: number | null;
  sets: WorkoutSet[];
  /** The routine's sets were done: a shorter session says nothing about the load. */
  complete: boolean;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The sessions of an exercise, oldest first, without the weights that look mistyped (Safety). */
function performancesOf(target: Target, workouts: readonly AdaptationWorkout[]): Performance[] {
  const { exercise } = target;
  const logged = workouts.flatMap((w) => {
    const sets = w.exercises
      .filter((e) => e.exerciseId === exercise.exerciseId)
      .flatMap((e) => e.sets)
      .filter((s) => setMatchesTracking(s, exercise.tracking));
    return sets.length === 0 ? [] : [{ workout: w, sets }];
  });
  // The top weight of each session: many warm-up sets must not hide the working ones.
  const tops = logged.flatMap(({ sets }) => {
    const kg = sets.flatMap((s) => s.weightKg ?? []);
    return kg.length > 0 ? [Math.max(...kg)] : [];
  });
  const heaviest = tops.length > 0 ? median(tops) * (1 + R.outlierShare) : Infinity;
  const fewest = Math.max(...target.setsBySession.values());
  return logged
    .map(({ workout, sets }) => {
      const asked = target.setsBySession.get(workout.programSessionId ?? '') ?? fewest;
      const working = sets
        .filter((s) => (s.weightKg ?? 0) <= heaviest)
        .sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0) || a.setNumber - b.setNumber)
        .slice(0, asked);
      return {
        localDate: workout.localDate,
        startedAt: workout.startedAt,
        rpe: workout.sessionRpe,
        sets: working,
        complete: working.length >= asked,
      };
    })
    .filter((p) => p.sets.length > 0)
    .sort(
      (a, b) =>
        a.localDate.localeCompare(b.localDate) || Date.parse(a.startedAt) - Date.parse(b.startedAt),
    );
}

/** The weight of a session done with one weight in every set; null when it changed. */
function sameWeight(p: Performance): number | null {
  const kg = p.sets[0]!.weightKg;
  return kg !== null && p.sets.every((s) => s.weightKg === kg) ? kg : null;
}

/** Weight and reps (or time) of a session, to compare two of them. */
const level = (p: Performance) => ({
  kg: Math.max(...p.sets.map((s) => s.weightKg ?? 0)),
  amount: mean(p.sets.map((s) => s.reps ?? s.durationS ?? 0)),
});

/** More weight, or more reps (or time) with the same weight. */
function improves(later: Performance, earlier: Performance): boolean {
  const a = level(earlier);
  const b = level(later);
  return b.kg > a.kg || (b.kg === a.kg && b.amount > a.amount);
}

/** Less weight or fewer reps, and more of neither: a load we lowered with more reps is not worse. */
function worsens(later: Performance, earlier: Performance): boolean {
  const a = level(earlier);
  const b = level(later);
  return b.kg <= a.kg && b.amount <= a.amount && (b.kg < a.kg || b.amount < a.amount);
}

// ── The rules of an exercise ─────────────────────────────────────────────────────────────────────

/** The reps a heavier load starts with: the bottom of the range, within the bounds (AC4). */
const startReps = (range: { min: number; max: number }): number =>
  Math.min(range.max, Math.max(range.min, PROGRAM_AI_BOUNDS.repsMin));

/**
 * The next weight up, or null when it is over 10 % (AC4). Compared in the user's unit, where 50 to 55 lb
 * is exactly 10 %. From a weight off the grid (12 kg) the step is a full one, not the 0.5 kg to the next
 * mark.
 */
function heavier(kg: number, units: Units): number | null {
  const shown = (value: number) => (units === 'imperial' ? roundTo(kgToLb(value), 1) : value);
  const step = units === 'imperial' ? R.weightStepLb : R.weightStepKg;
  let toKg = stepWeight(kg, 1, units);
  if (shown(toKg) - shown(kg) < step / 2) toKg = stepWeight(toKg, 1, units);
  if (kg <= 0 || toKg <= kg) return null;
  return shown(toKg) / shown(kg) - 1 <= R.raiseShareMax + 1e-9 ? toKg : null;
}

const rangeOf = (e: Pick<ProgramExercise, 'repsMin' | 'repsMax'>) =>
  e.repsMin === null || e.repsMax === null ? null : { min: e.repsMin, max: e.repsMax };

function raiseOf(
  target: Target,
  last: readonly Performance[],
  context: { units: Units; cautious: boolean },
): AdaptationChange | null {
  const { exercise } = target;
  if (last.some((p) => p.rpe !== null && p.rpe > R.raiseRpeMax)) return null;
  const facts = { id: exercise.exerciseId, label: exercise.label, sessions: last.length };

  if (exercise.tracking === 'duration') {
    const fromS = exercise.durationS;
    if (fromS === null || !last.every((p) => p.sets.every((s) => (s.durationS ?? 0) >= fromS))) {
      return null;
    }
    const toS = Math.min(PROGRAM_AI_BOUNDS.durationSMax, fromS + R.durationStepS);
    return toS > fromS ? { kind: 'raise_time', ...facts, fromS, toS } : null;
  }

  const range = rangeOf(exercise);
  if (range === null || !last.every((p) => p.sets.every((s) => (s.reps ?? 0) >= range.max))) {
    return null;
  }
  if (exercise.tracking === 'weight_reps') {
    const [before, now] = [sameWeight(last[0]!), sameWeight(last.at(-1)!)];
    if (before === null || now === null || now < before) return null;
    // A cautious profile never works under 6 reps with more weight: its range goes up first.
    const lowReps = context.cautious && range.min < PROGRAM_AI_BOUNDS.repsMinCautious;
    const toKg = lowReps ? null : heavier(now, context.units);
    if (toKg !== null) {
      const reps = startReps(range);
      return { kind: 'raise_weight', ...facts, range, fromKg: now, toKg, reps };
    }
  } else if (level(last.at(-1)!).kg < level(last[0]!).kg) {
    return null;
  }
  const max = Math.min(PROGRAM_AI_BOUNDS.repsMax, range.max + R.repsStep);
  if (max <= range.max) return null;
  const to = { min: range.min + (max - range.max), max };
  return { kind: 'raise_reps', ...facts, from: range, to };
}

/** At least half of the sets under the bottom of the range. */
const missed = (p: Performance, range: { min: number }) =>
  p.sets.filter((s) => (s.reps ?? 0) < range.min).length >= p.sets.length * R.missedSetsShare;

/**
 * The reps ask for another load, but the sets had different weights, so there is no weight to move: it is
 * left alone, and it is no stall either.
 */
function unclearLoad(target: Target, last: readonly Performance[]): boolean {
  const range = rangeOf(target.exercise);
  if (target.exercise.tracking !== 'weight_reps' || range === null) return false;
  if (last.every((p) => sameWeight(p) !== null)) return false;
  return (
    last.every((p) => p.sets.every((s) => (s.reps ?? 0) >= range.max)) ||
    last.every((p) => missed(p, range))
  );
}

function lowerOf(
  target: Target,
  last: readonly Performance[],
  context: { units: Units },
): AdaptationChange | null {
  const { exercise } = target;
  const range = rangeOf(exercise);
  if (exercise.tracking !== 'weight_reps' || range === null) return null;
  const fromKg = sameWeight(last.at(-1)!);
  if (fromKg === null || !last.every((p) => missed(p, range))) return null;
  // Lowered since the session before: the new load gets its two sessions too.
  if (level(last.at(-1)!).kg < level(last[0]!).kg) return null;
  const imperial = context.units === 'imperial';
  const share = (imperial ? kgToLb(fromKg) : fromKg) * R.lowerShare;
  const steps = Math.max(1, Math.round(share / (imperial ? R.weightStepLb : R.weightStepKg)));
  let toKg = fromKg;
  for (let i = 0; i < steps; i++) toKg = stepWeight(toKg, -1, context.units);
  if (toKg <= 0) return null;
  return {
    kind: 'lower_weight',
    id: exercise.exerciseId,
    label: exercise.label,
    sessions: last.length,
    range,
    fromKg,
    toKg,
    reps: range.min,
  };
}

/** How many sessions without more weight, reps or time, when they are enough for a stall. */
function stalledSessions(all: readonly Performance[]): number | null {
  // Less weight than the session before starts the count again: the user climbs from there.
  const restart = all.findLastIndex((p, i) => i > 0 && level(p).kg < level(all[i - 1]!).kg);
  const complete = all.slice(Math.max(restart, 0));
  const last = complete.at(-1);
  if (!last || complete.length < R.stallSessions) return null;
  // The newest session at least `stallDays` before the last one is what the later ones had to beat.
  const from = complete.findLastIndex(
    (p) => daysBetween(p.localDate, last.localDate) >= R.stallDays,
  );
  if (from < 0 || complete.length - from < R.stallSessions) return null;
  const [first, ...later] = complete.slice(from);
  return later.some((p) => improves(p, first!)) ? null : later.length + 1;
}

/**
 * The exercises that can take the place of a stalled one (AC8): from the curated catalog, the same main
 * muscle, reps in both, equipment the user has, no injured area and not in the routine already. The most
 * alike first.
 */
export function swapCandidates(input: {
  exerciseId: string;
  program: Pick<Program, 'sessions'>;
  catalog: readonly ProgramCatalogEntry[];
  profile: Pick<Profile, 'equipmentAccess' | 'injuryAreas'>;
  locale: Locale;
}): SwapCandidate[] {
  const byId = new Map(input.catalog.map((e) => [e.id, e]));
  const from = byId.get(input.exerciseId);
  const main = from?.primaryMuscles[0];
  if (!from || !main) return [];
  const used = new Set(input.program.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId)));
  const access = input.profile.equipmentAccess;
  // Unknown equipment: only what the routine already uses.
  const can = new Set(
    access
      ? ACCESS_EQUIPMENT[access]
      : ['bodyweight', ...[...used].flatMap((id) => (id && byId.get(id)?.equipment) || [])],
  );
  const timed = (e: ProgramCatalogEntry) => e.tracking === 'duration';
  const shared = <T>(a: readonly T[], b: readonly T[]) => a.filter((x) => b.includes(x)).length;
  return input.catalog
    .filter(
      (e) =>
        e.origin === 'catalog' &&
        e.key !== null &&
        !used.has(e.id) &&
        e.category === from.category &&
        e.tracking !== 'distance_duration' &&
        timed(e) === timed(from) &&
        e.primaryMuscles.includes(main) &&
        (e.equipment.length === 0 ? can.has('bodyweight') : e.equipment.every((q) => can.has(q))) &&
        loadsAreas(e, input.profile.injuryAreas).length === 0,
    )
    .map((e, order) => ({
      e,
      order,
      likeness:
        2 * shared(e.primaryMuscles, from.primaryMuscles) +
        shared(e.secondaryMuscles, from.secondaryMuscles) +
        (e.tracking === from.tracking ? 1 : 0),
    }))
    .sort((a, b) => b.likeness - a.likeness || a.order - b.order)
    .slice(0, R.swapCandidatesMax)
    .map(({ e }) => ({ exerciseId: e.id, label: labelFor(e, input.locale) }));
}

// ── The proposal ─────────────────────────────────────────────────────────────────────────────────

type InjuryProfile = Pick<Profile, 'safetyFlags' | 'injuryAreas'>;

const hasUnknownInjury = (profile: InjuryProfile) =>
  profile.safetyFlags.includes('injury') && profile.injuryAreas.length === 0;

/** Why the profile keeps an exercise from going up, or null (AC5). */
function blockedByProfile(
  profile: InjuryProfile,
  entry: ProgramCatalogEntry | undefined,
): AdaptationReason | null {
  if (profile.safetyFlags.includes('high_training_load')) return 'raises_blocked_training_load';
  if (hasUnknownInjury(profile)) return 'raises_blocked_injury';
  if (profile.injuryAreas.length === 0) return null;
  // The user's own exercise says no areas: with a sore one, it does not go up either
  return !entry || entry.origin !== 'catalog' || loadsAreas(entry, profile.injuryAreas).length > 0
    ? 'raises_blocked_injury'
    : null;
}

/** Days of the reviewed week with little sleep or high stress. */
function tiredDaysOf(checkins: readonly CheckinPoint[], weekStart: string): number {
  return latestPerDay(checkins).filter(
    (c) =>
      within(c.localDate, weekStart, addDays(weekStart, 6)) &&
      ((c.sleepMinutes !== null && c.sleepMinutes < R.poorSleepMinutes) || c.stress === 'high'),
  ).length;
}

/**
 * The week's proposal (AC2), or null when there is nothing to look at yet: a flag that stops it (AC15),
 * or fewer than 3 sessions of the routine in the last 14 days (AC1).
 */
export function trainingAdaptation(
  input: TrainingAdaptationInput & { locale: Locale },
): AdaptationDraft | null {
  const { weekStart, today, profile, program } = input;
  const flags = profile.safetyFlags;
  if (!adaptationOffered(flags)) return null;
  const gym = input.workouts.filter((w) => w.kind === 'gym' && w.localDate <= today);
  const sessionIds = new Set(program.sessions.map((s) => s.id));
  const recent = gym.filter(
    (w) =>
      w.programSessionId !== null &&
      sessionIds.has(w.programSessionId) &&
      daysBetween(w.localDate, today) < R.recentDays,
  );
  if (recent.length < R.minRecentSessions) return null;

  // A lighter week says nothing about the loads (AC12).
  const light = (date: string) => input.deloads.some((d) => within(date, d.from, d.to));
  const normal = gym.filter(
    (w) => w.localDate >= adaptationWindowStart(weekStart) && !light(w.localDate),
  );
  const byId = new Map(input.catalog.map((e) => [e.id, e]));
  // Cardio has no load to move (Out of scope).
  const targets = targetsOf(program.sessions).filter(
    ({ exercise }) =>
      exercise.tracking !== 'distance_duration' &&
      byId.get(exercise.exerciseId)?.category !== 'cardio',
  );
  const performances = new Map(
    targets.map((t) => [t.exercise.exerciseId, performancesOf(t, normal)]),
  );

  // ── The numbers of the week
  const weekEnd = addDays(weekStart, 6);
  const lastWeek = addDays(weekStart, -7);
  const lastDeload = [...input.deloads].sort((a, b) => a.from.localeCompare(b.from)).at(-1) ?? null;
  // The hard weeks before a lighter week led to it: they are not tiredness again.
  const signsFrom = lastDeload && lastDeload.to >= lastWeek ? addDays(lastDeload.to, 1) : lastWeek;
  const rpes = normal
    .filter((w) => w.localDate >= signsFrom)
    .flatMap((w) => (w.sessionRpe === null ? [] : [w.sessionRpe]));
  const tiredDays = tiredDaysOf(input.checkins, weekStart);
  const tiredSigns: AdaptationInputs['tiredSigns'] = [];
  if (rpes.length >= R.deload.rpeSessions && mean(rpes) >= R.deload.rpeMin) {
    tiredSigns.push('effort');
  }
  const pairs = [...performances.values()].flatMap((all) => {
    const before = all.findLast((p) => within(p.localDate, signsFrom, addDays(lastWeek, 6)));
    const now = all.findLast((p) => within(p.localDate, weekStart, weekEnd));
    return before && now ? [{ before, now }] : [];
  });
  const worse = pairs.filter(({ before, now }) => worsens(now, before)).length;
  if (pairs.length > 0 && worse >= pairs.length * R.deload.worseShare) {
    tiredSigns.push('performance');
  }
  if (tiredDays >= R.deload.tiredDays) tiredSigns.push('sleep_stress');

  const fewFrom = addDays(weekStart, -7 * (R.fewSessionsWeeks - 1));
  const declared = profile.plannedActivities
    .filter((a) => a.kind === 'strength')
    .reduce((sum, a) => sum + a.sessionsPerWeek, 0);
  const expected = input.plannedSessions || declared * R.fewSessionsWeeks;
  const inputs: AdaptationInputs = {
    sessionsDone: gym.filter((w) => within(w.localDate, fewFrom, weekEnd)).length,
    sessionsExpected: expected > 0 ? expected : null,
    meanRpe: rpes.length > 0 ? roundTo(mean(rpes), 1) : null,
    tiredDays,
    tiredSigns,
  };

  const tired = tiredSigns.length >= R.deload.signsNeeded;
  const reasons = new Set<AdaptationReason>();
  const finish = (changes: AdaptationChange[]): AdaptationDraft => {
    if (changes.length > 0 && flags.includes('medical_condition')) reasons.add('ask_doctor');
    if (changes.length === 0 && reasons.size === 0) {
      reasons.add(tired ? 'raises_blocked_tired' : 'on_track');
    }
    return {
      weekStart,
      programId: program.id,
      status: changes.length > 0 ? 'proposed' : 'no_change',
      changes,
      reasons: [...reasons],
      inputs,
      rulesVersion: R.version,
    };
  };

  // ── The lighter week
  // The week of a lighter week in course stays as it is
  if (lastDeload && today <= lastDeload.to) {
    reasons.add('deload_active');
    return finish([]);
  }
  if (tired) {
    // Both proposals read weeks after a recent lighter week
    const again =
      lastDeload !== null &&
      daysBetween(lastDeload.to, today) <= 7 * R.deload.againWeeks &&
      input.previous !== null &&
      input.previous.weekStart > lastDeload.to &&
      input.previous.inputs.tiredSigns.length >= R.deload.signsNeeded;
    if (again) reasons.add('see_professional');
    else if (!lastDeload || daysBetween(lastDeload.to, today) > 7 * R.deload.pauseWeeks) {
      return finish([{ kind: 'deload', id: DELOAD_CHANGE_ID }]);
    }
  }

  // ── Few sessions: the days belong to the user
  const trainedSince = gym.some((w) => w.localDate <= addDays(fewFrom, 6));
  if (trainedSince && expected > 0 && inputs.sessionsDone < expected * R.fewSessionsShare) {
    reasons.add('few_sessions');
    return finish([]);
  }

  // ── Each exercise
  const ageBand = programAgeBand(profile.birthDate, today);
  const cautious =
    flags.includes('teen_limited') ||
    flags.includes('medical_condition') ||
    ageBand === '16-17' ||
    ageBand === '65+';
  const careful = cautious || profile.trainingExperience === 'beginner';
  const context = { units: profile.units, cautious: careful };
  const unknownInjury = hasUnknownInjury(profile);

  /** Why this exercise cannot go up, or null (AC5). */
  const blocked = (exerciseId: string): AdaptationReason | null => {
    if (tiredDays >= R.blockedTiredDays) return 'raises_blocked_sleep_stress';
    if (tired) return 'raises_blocked_tired';
    return blockedByProfile(profile, byId.get(exerciseId));
  };

  const changes: AdaptationChange[] = [];
  let raises = 0;
  let swaps = 0;
  for (const target of targets) {
    if (changes.length >= R.changesMax) break;
    const { exercise } = target;
    const all = performances.get(exercise.exerciseId)!;
    const complete = all.filter((p) => p.complete);
    if (target.mixed || complete.length < R.sessionsInRow) continue;
    // A change accepted and not done yet waits for its session.
    if (pendingNext(exercise, { lastDoneAt: all.at(-1)!.startedAt })) continue;
    const last = complete.slice(-R.sessionsInRow);
    const raise = raiseOf(target, last, context);
    if (raise) {
      const reason = blocked(exercise.exerciseId);
      if (reason) reasons.add(reason);
      else if (!cautious || raises < R.raisesMaxCautious) {
        raises++;
        changes.push(raise);
      }
      continue;
    }
    if (unclearLoad(target, last)) continue;
    const lower = lowerOf(target, last, context);
    if (lower) {
      changes.push(lower);
      continue;
    }
    const stalled = stalledSessions(complete);
    if (stalled !== null && swaps < R.swapsMax) {
      swaps++;
      changes.push({
        kind: 'swap',
        id: exercise.exerciseId,
        label: exercise.label,
        sessions: stalled,
        candidates: unknownInjury
          ? []
          : swapCandidates({
              exerciseId: exercise.exerciseId,
              program,
              catalog: input.catalog,
              profile,
              locale: input.locale,
            }),
        to: null,
      });
    }
  }
  return finish(changes);
}

// ── The decision (AC10, AC13, AC14) ──────────────────────────────────────────────────────────────

const usesOf = (program: Pick<Program, 'sessions'>, exerciseId: string) =>
  program.sessions.flatMap((s) => s.exercises.filter((e) => e.exerciseId === exerciseId));

/** What may have changed since the proposal was computed. */
export interface AdaptationFacts {
  /** When the proposal was computed. */
  createdAt: string;
  profile: InjuryProfile;
  catalog: readonly ProgramCatalogEntry[];
  stats: ReadonlyMap<string, ExerciseStats>;
}

/** The heaviest sets of the last session, as many as the routine asks. */
const workingSets = (exercise: Pick<ProgramExercise, 'sets'>, stats: ExerciseStats | null) =>
  [...(stats?.last.sets ?? [])]
    .sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0))
    .slice(0, exercise.sets);

/** The change still follows from the profile and from what was logged after it was computed. */
function changeHolds(
  exercise: ProgramExercise,
  change: Exclude<AdaptationChange, { kind: 'deload' }>,
  facts: AdaptationFacts,
): boolean {
  const entryOf = (id: string) => facts.catalog.find((e) => e.id === id);
  if (change.kind === 'swap') {
    if (change.to === null) return true;
    if (hasUnknownInjury(facts.profile)) return false;
    const to = entryOf(change.to.exerciseId);
    return !to || loadsAreas(to, facts.profile.injuryAreas).length === 0;
  }
  const raises = change.kind !== 'lower_weight';
  if (raises && blockedByProfile(facts.profile, entryOf(change.id)) !== null) return false;
  if (change.kind !== 'raise_weight' && change.kind !== 'lower_weight') return true;
  const stats = facts.stats.get(change.id);
  if (!stats || Date.parse(stats.lastDoneAt) <= Date.parse(facts.createdAt)) return true;
  // Done again meanwhile: the same weight, and reps that still ask for the change
  const sets = workingSets(exercise, stats);
  if (sets.length === 0 || sets[0]!.weightKg !== change.fromKg) return false;
  const inRange = sets.every((s) => (s.reps ?? 0) >= change.range.min);
  return raises ? inRange : !inRange;
}

/**
 * Whether the routine is still the one the change was computed for (AC14) and, with `facts`, whether the
 * profile and the newer logs still allow it.
 */
export function changeFits(
  program: Pick<Program, 'sessions'>,
  change: AdaptationChange,
  facts?: AdaptationFacts,
): boolean {
  if (change.kind === 'deload') return program.sessions.some((s) => s.exercises.length > 0);
  const uses = usesOf(program, change.id);
  if (uses.length === 0) return false;
  if (change.kind === 'swap' && change.to && usesOf(program, change.to.exerciseId).length > 0) {
    return false;
  }
  if (facts && !uses.every((e) => changeHolds(e, change, facts))) return false;
  const range =
    change.kind === 'raise_reps' ? change.from : 'range' in change ? change.range : null;
  if (range) return uses.every((e) => e.repsMin === range.min && e.repsMax === range.max);
  if (change.kind === 'raise_time') return uses.every((e) => e.durationS === change.fromS);
  return true;
}

/** Whether the user can tick it: it fits, and a swap has its exercise. */
export const canApplyChange = (
  program: Pick<Program, 'sessions'>,
  change: AdaptationChange,
  facts?: AdaptationFacts,
): boolean => changeFits(program, change, facts) && (change.kind !== 'swap' || change.to !== null);

/** The ticks the screen opens with: everything but the swaps (AC8). */
export const defaultChangeIds = (
  program: Pick<Program, 'sessions'>,
  changes: readonly AdaptationChange[],
  facts?: AdaptationFacts,
): string[] =>
  changes.filter((c) => c.kind !== 'swap' && canApplyChange(program, c, facts)).map((c) => c.id);

/** The 7 days of a lighter week accepted today. */
export const deloadWeekFrom = (today: string): DeloadWeek => ({
  from: today,
  to: addDays(today, R.deload.days - 1),
});

/**
 * The weight the exercise goes back to after the lighter week: that week's logs are lighter, so without
 * it the next sessions would copy them.
 */
function afterDeload(
  exercise: ProgramExercise,
  stats: ExerciseStats | null,
  setAt: string,
): ProgramExercise {
  const pending = pendingNext(exercise, stats);
  if (pending) return { ...exercise, next: { ...pending, setAt } };
  if (exercise.tracking !== 'weight_reps' && exercise.tracking !== 'reps') return exercise;
  const weights = workingSets(exercise, stats)
    .flatMap((s) => (s.weightKg ? [s.weightKg] : []))
    .sort((a, b) => a - b);
  if (weights.length === 0) return exercise;
  // The weight of most working sets; the middle one when they all differ
  const times = (kg: number) => weights.filter((w) => w === kg).length;
  const most = Math.max(...weights.map(times));
  const usual = most > 1 ? weights.filter((w) => times(w) === most) : weights;
  const weightKg = usual[Math.floor((usual.length - 1) / 2)]!;
  return { ...exercise, next: { weightKg, reps: null, durationS: null, setAt } };
}

export type ApplyAdaptationResult =
  | { ok: true; program: Program; deload: DeloadWeek | null }
  /** Changes that are not in the proposal, no longer fit the routine or have no exercise to swap to. */
  | { ok: false; staleIds: string[] };

/**
 * "Aplicar N cambios" (AC10): the routine with the ticked changes in one write. Session ids, order, sets
 * and rests stay. A lighter week leaves every target as it is and only keeps the weight to go back to.
 */
export function applyAdaptation(input: {
  program: Program;
  changes: readonly AdaptationChange[];
  changeIds: readonly string[];
  /** For the name and tracking of a swap. */
  exercises: ReadonlyMap<string, LoggableExercise>;
  /** The profile and the logs now; the stats also give the weights a lighter week goes back to. */
  facts: AdaptationFacts;
  now: string;
  today: string;
  locale: Locale;
}): ApplyAdaptationResult {
  const { program, now } = input;
  const byId = new Map(input.changes.map((c) => [c.id, c]));
  const staleIds = input.changeIds.filter((id) => {
    const change = byId.get(id);
    if (!change || !canApplyChange(program, change, input.facts)) return true;
    return change.kind === 'swap' && !input.exercises.has(change.to!.exerciseId);
  });
  if (staleIds.length > 0) return { ok: false, staleIds };
  const chosen = new Map(input.changeIds.map((id) => [id, byId.get(id)!]));
  const deload = chosen.has(DELOAD_CHANGE_ID) ? deloadWeekFrom(input.today) : null;
  // Past a late Sunday session in the Americas; in Spain it is still before a Monday one
  const deloadEnd = deload && `${addDays(deload.to, 1)}T04:00:00.000Z`;

  const apply = (exercise: ProgramExercise): ProgramExercise => {
    if (exercise.exerciseId === null) return exercise;
    if (deloadEnd) {
      return afterDeload(exercise, input.facts.stats.get(exercise.exerciseId) ?? null, deloadEnd);
    }
    const change = chosen.get(exercise.exerciseId);
    if (!change) return exercise;
    const empty = { weightKg: null, reps: null, durationS: null, setAt: now };
    switch (change.kind) {
      case 'raise_weight':
      case 'lower_weight':
        return { ...exercise, next: { ...empty, weightKg: change.toKg, reps: change.reps } };
      case 'raise_reps':
        return { ...exercise, repsMin: change.to.min, repsMax: change.to.max, next: null };
      case 'raise_time':
        return { ...exercise, durationS: change.toS, next: { ...empty, durationS: change.toS } };
      case 'swap': {
        const to = input.exercises.get(change.to!.exerciseId)!;
        return {
          ...exercise,
          exerciseId: to.id,
          label: labelFor(to, input.locale),
          tracking: to.tracking,
          next: null,
        };
      }
      case 'deload':
        return exercise;
    }
  };
  const sessions = program.sessions.map((s) => ({ ...s, exercises: s.exercises.map(apply) }));
  return { ok: true, program: { ...program, sessions, recordedAt: now }, deload };
}

/** "Deshacer" (AC13): the sessions as they were; null when the routine changed since. */
export function undoAdaptation(
  program: Program,
  before: { sessions: ProgramSession[]; appliedAt: string },
  now: string,
): Program | null {
  if (Date.parse(program.recordedAt) !== Date.parse(before.appliedAt)) return null;
  return { ...program, sessions: before.sessions, recordedAt: now };
}

/**
 * The proposal the card shows (AC1, AC3): one to decide until the user does, and one without changes
 * until "Entendido" (`dismissedWeek`, kept on the device; closing a proposal's card keeps it too).
 */
export function adaptationToShow(
  response: Pick<TrainingAdaptationResponse, 'adaptation'> | null | undefined,
  dismissedWeek: string | null,
): TrainingAdaptation | null {
  const adaptation = response?.adaptation ?? null;
  if (!adaptation || adaptation.weekStart === dismissedWeek) return null;
  return adaptation.status === 'proposed' || adaptation.status === 'no_change' ? adaptation : null;
}
