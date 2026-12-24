import {
  ADAPTATION_RULES,
  WORKOUT_LIMITS,
  type DeloadWeek,
  type Readiness,
  type SetValues,
  type Units,
} from '@pt/contracts';
import type { LiveExercise, LiveSession, LiveSet } from '../training/session';
import { kgToLb, lbToKg, roundTo } from '../units';
import {
  READINESS_RULES,
  readinessHeadline,
  sessionCut,
  type ReadinessHeadline,
} from './readiness';

/**
 * The readiness adjustment of a live session (spec 011 AC7, AC8). It is applied once, when a routine
 * session starts live for today, and kept on the session in device storage, so a check-in saved
 * later never changes a started session (AC10) and "Entrenar normal" works after a restart. Nothing of
 * it reaches the stored workout.
 */
export interface SessionReadiness {
  level: 'reduced' | 'low';
  /** The reason the banner shows. */
  headline: ReadinessHeadline;
  /** The last set of each exercise that lost one, to put back with "Entrenar normal". */
  removedSets: { exerciseUid: string; sets: LiveSet[] }[];
  /** The last exercise of a low day, with its position. */
  removedExercise: { index: number; exercise: LiveExercise } | null;
}

/** What the lighter week took from a session (spec 031 AC12), to put back with "Entrenar normal". */
export interface SessionDeload {
  /** The last day of the lighter week. */
  to: string;
  removedSets: { exerciseUid: string; sets: LiveSet[] }[];
  /** The values of the sets that start with less weight, as they were. */
  placeholders: { setId: string; placeholder: SetValues }[];
  /** The "Objetivo" of each exercise, hidden while its weights are lighter. */
  targets: { exerciseUid: string; target: NonNullable<LiveExercise['target']> }[];
}

/** 10 % less, down to a step of the user's unit; a weight that would reach zero stays. */
export function deloadWeight(weightKg: number, units: Units): number {
  const target = weightKg * (1 - ADAPTATION_RULES.deload.weightShare);
  const light =
    units === 'imperial'
      ? roundTo(
          lbToKg(
            Math.floor(roundTo(kgToLb(target) / ADAPTATION_RULES.weightStepLb, 3)) *
              ADAPTATION_RULES.weightStepLb,
          ),
          2,
        )
      : roundTo(
          Math.floor(roundTo(target / ADAPTATION_RULES.weightStepKg, 6)) *
            ADAPTATION_RULES.weightStepKg,
          2,
        );
  return light > 0 ? light : weightKg;
}

/**
 * A routine session started live in an accepted lighter week (spec 031 AC12): one set less in the
 * exercises with 3 or more, and less weight in every set. Made once, at start and before
 * `adjustSessionForReadiness`, which then takes no second set.
 */
export function lightenSession(
  session: LiveSession,
  deload: DeloadWeek | null,
  today: string,
  units: Units,
): LiveSession {
  if (!deload || today < deload.from || today > deload.to) return session;
  if (session.mode !== 'live' || session.localDate !== today) return session;
  if (session.inputMethod !== 'program' || session.deload !== undefined) return session;
  if (session.exercises.some((e) => e.sets.some((s) => s.completedAt !== null))) return session;
  const removedSets: SessionDeload['removedSets'] = [];
  const placeholders: SessionDeload['placeholders'] = [];
  const targets: SessionDeload['targets'] = [];
  const exercises = session.exercises.map((exercise) => {
    let sets = exercise.sets;
    if (sets.length > ADAPTATION_RULES.deload.minSets) {
      removedSets.push({ exerciseUid: exercise.uid, sets: sets.slice(-1) });
      sets = sets.slice(0, -1);
    }
    sets = sets.map((set) => {
      const kg = set.placeholder?.weightKg ?? null;
      if (!set.placeholder || kg === null) return set;
      const light = deloadWeight(kg, units);
      if (light === kg) return set;
      placeholders.push({ setId: set.id, placeholder: set.placeholder });
      return { ...set, placeholder: { ...set.placeholder, weightKg: light } };
    });
    if (!exercise.target) return { ...exercise, sets };
    targets.push({ exerciseUid: exercise.uid, target: exercise.target });
    return { ...exercise, sets, target: null };
  });
  return { ...session, exercises, deload: { to: deload.to, removedSets, placeholders, targets } };
}

/**
 * On a `reduced` or `low` day, a routine session started live for `today` loses one set from every
 * exercise with 3 or more and, on a low day with more than 4 exercises, its last exercise. Any other
 * session started live today (free, repeated) is kept as it is but carries the reason. A normal or
 * unknown day only marks the session as evaluated (`readiness: null`). A past session, a session on
 * another day, and a session already evaluated or with a completed set are returned unchanged: the
 * adjustment happens once, at start (AC10). A session already lighter for its week (spec 031) loses no
 * second set.
 */
export function adjustSessionForReadiness(
  session: LiveSession,
  readiness: Readiness,
  today: string,
): LiveSession {
  if (session.mode !== 'live' || session.localDate !== today) return session;
  const started = session.exercises.some((e) => e.sets.some((s) => s.completedAt !== null));
  if (session.readiness !== undefined || started) return session;
  const headline = readinessHeadline(readiness);
  if (headline === null || readiness.level === 'normal' || readiness.level === 'unknown') {
    return { ...session, readiness: null };
  }
  const level = readiness.level;

  const noCut: SessionReadiness = { level, headline, removedSets: [], removedExercise: null };
  if (session.inputMethod !== 'program') return { ...session, readiness: noCut };

  const cut = sessionCut(
    session.exercises.map((e) => e.sets.length),
    level,
  );
  const lastIndex = session.exercises.length - 1;
  const removedExercise = cut.exercise
    ? { index: lastIndex, exercise: session.exercises[lastIndex]! }
    : null;
  const kept = cut.exercise ? session.exercises.slice(0, -1) : session.exercises;

  const removedSets: SessionReadiness['removedSets'] = [];
  const exercises = kept.map((exercise) => {
    if (!cut.sets || session.deload || exercise.sets.length <= READINESS_RULES.minSetsPerExercise)
      return exercise;
    removedSets.push({ exerciseUid: exercise.uid, sets: exercise.sets.slice(-1) });
    return { ...exercise, sets: exercise.sets.slice(0, -1) };
  });

  return { ...session, exercises, readiness: { level, headline, removedSets, removedExercise } };
}

/** Whether the banner offers "Entrenar normal": something was removed (AC8). */
export function canTrainNormally(session: LiveSession): boolean {
  const { readiness, deload } = session;
  if (deload && (deload.removedSets.length > 0 || deload.placeholders.length > 0)) return true;
  return !!readiness && (readiness.removedSets.length > 0 || readiness.removedExercise !== null);
}

/**
 * "Entrenar normal" (AC8): the removed sets go back at the end of their exercise (the sets done or
 * added meanwhile stay) with the week's lighter weights undone, the removed exercise goes back to its place, and the line is hidden. An
 * exercise the user removed meanwhile stays removed, one they added again is not doubled, and the
 * workout limits hold (the final `PUT` would reject more).
 */
export function restoreSessionVolume(session: LiveSession): LiveSession {
  const readiness = session.readiness ?? null;
  const deload = session.deload ?? null;
  if (!readiness && !deload) return session;
  const removedSets = [...(readiness?.removedSets ?? []), ...(deload?.removedSets ?? [])];
  const original = new Map(deload?.placeholders.map((p) => [p.setId, p.placeholder]));
  const restore = (exercise: LiveExercise): LiveExercise => {
    const removed = removedSets.filter((r) => r.exerciseUid === exercise.uid);
    const sets = [...exercise.sets, ...removed.flatMap((r) => r.sets)]
      .slice(0, WORKOUT_LIMITS.setsPerExerciseMax)
      .map((set) => {
        const placeholder = original.get(set.id);
        return placeholder && set.completedAt === null ? { ...set, placeholder } : set;
      });
    const target = deload?.targets.find((t) => t.exerciseUid === exercise.uid)?.target;
    return { ...exercise, sets, ...(target ? { target } : {}) };
  };
  const exercises = session.exercises.map(restore);
  const back = readiness?.removedExercise;
  if (
    back &&
    exercises.length < WORKOUT_LIMITS.exercisesPerSessionMax &&
    !exercises.some((e) => e.uid === back.exercise.uid || e.exerciseId === back.exercise.exerciseId)
  ) {
    exercises.splice(Math.min(back.index, exercises.length), 0, restore(back.exercise));
  }
  return { ...session, exercises, readiness: null, ...(deload ? { deload: null } : {}) };
}
