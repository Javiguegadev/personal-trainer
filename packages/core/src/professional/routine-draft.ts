import {
  WORKOUT_LIMITS,
  type Exercise,
  type ExerciseStats,
  type Program,
  type ProposalPayload,
  type Workout,
} from '@pt/contracts';
import { programRequestBody } from '../training/program';
import type { ProgramDraft } from '../training/routine';
import { customExercise } from '../training/write';

/**
 * A professional's routine in proposal mode (spec 022 AC12, D49): the exercises it can hold, the
 * client's recent ones and the proposal built from the editor's draft. Pure.
 */

/**
 * The exercises a routine proposal can hold: the catalog's, then the client's own exercises found in
 * their routine and their workouts (the API resolves a proposal's exercises as the client), never the
 * professional's own. A client's exercise is named as their routine calls it, else their newest workout.
 */
export function proposalExercises(input: {
  /** `GET /exercises` as the professional: the catalog and their own exercises. */
  exercises: readonly Exercise[];
  program: Pick<Program, 'sessions'> | null;
  workouts: readonly Pick<Workout, 'localDate' | 'startedAt' | 'exercises'>[];
}): Exercise[] {
  const catalog = input.exercises.filter((e) => e.origin === 'catalog');
  const known = new Set(catalog.map((e) => e.id));
  const own: Exercise[] = [];
  const add = (exerciseId: string | null, label: string, tracking: Exercise['tracking']) => {
    if (exerciseId === null || known.has(exerciseId) || label.trim() === '') return;
    known.add(exerciseId);
    own.push(customExercise(exerciseId, { name: label, tracking, primaryMuscle: null }));
  };
  for (const session of input.program?.sessions ?? []) {
    for (const e of session.exercises) add(e.exerciseId, e.label, e.tracking);
  }
  const newest = [...input.workouts].sort(
    (a, b) => b.localDate.localeCompare(a.localDate) || b.startedAt.localeCompare(a.startedAt),
  );
  for (const workout of newest) {
    for (const e of workout.exercises) add(e.exerciseId, e.label, e.tracking);
  }
  return [...catalog, ...own];
}

/** The exercises the client did lately, most recently first, for the picker's recents (spec 009 AC5). */
export function clientRecentExerciseIds(
  records: readonly Pick<ExerciseStats, 'exerciseId' | 'lastDoneAt'>[],
): string[] {
  return [...records]
    .sort((a, b) => Date.parse(b.lastDoneAt) - Date.parse(a.lastDoneAt))
    .slice(0, WORKOUT_LIMITS.recentExercisesMax)
    .map((s) => s.exerciseId);
}

/**
 * The proposal of a routine from the editor's draft (AC12): the routine as "Mi rutina" writes it, and
 * the client's routine it started from (null when they had none), so accepting knows whether the client
 * changed theirs since (AC16, D40). The sessions keep their ids, and with them the rotation.
 */
export function routineProposalPayload(
  draft: ProgramDraft,
  base: Pick<Program, 'id' | 'recordedAt'> | null,
): Extract<ProposalPayload, { kind: 'routine' }> {
  return {
    kind: 'routine',
    program: programRequestBody({
      ...draft,
      // The client's pending weekly changes (spec 031) are not part of the professional's routine
      sessions: draft.sessions.map((s) => ({
        ...s,
        exercises: s.exercises.map((e) => ({ ...e, next: null })),
      })),
    }),
    base: base ? { programId: base.id, recordedAt: base.recordedAt } : null,
  };
}
