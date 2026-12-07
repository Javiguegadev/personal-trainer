/**
 * The lines of a routine or a week edited by hand (spec 021 AC10, D27): "Editar" opens the editor of
 * "Mi rutina" or "Mi semana", which may change anything, so the summary's lines are computed again by
 * comparing what is saved now with what "Confirmar" will save.
 */
import type { ProgramExercise, VoiceProgram, VoiceRoutineChange } from '@pt/contracts';

const routineLine = (
  action: VoiceRoutineChange['action'],
  sessionName: string,
  over: Partial<VoiceRoutineChange> = {},
): VoiceRoutineChange => ({
  action,
  sessionName,
  exerciseLabel: null,
  sets: null,
  repsMin: null,
  repsMax: null,
  durationS: null,
  newName: null,
  ...over,
});

/** An exercise's line with the target it has after the change. */
const exerciseLine = (
  action: 'add_exercise' | 'update_exercise',
  sessionName: string,
  exercise: ProgramExercise,
) =>
  routineLine(action, sessionName, {
    exerciseLabel: exercise.label,
    sets: exercise.sets,
    repsMin: exercise.repsMin,
    repsMax: exercise.repsMax,
    durationS: exercise.durationS,
  });

/** An exercise that no longer exists keeps only its name. */
const exerciseKey = (exercise: ProgramExercise) => exercise.exerciseId ?? `label:${exercise.label}`;

const sameTarget = (a: ProgramExercise, b: ProgramExercise) =>
  a.sets === b.sets &&
  a.repsMin === b.repsMin &&
  a.repsMax === b.repsMax &&
  a.durationS === b.durationS &&
  a.restS === b.restS;

/**
 * The routine's lines: its name, then each session in order (renamed or new, its exercises removed,
 * added, with new targets, in a new order), then the sessions removed. The same exercise twice in a
 * session is matched card by card in order.
 */
export function voiceRoutineChanges(
  before: VoiceProgram,
  after: VoiceProgram,
): VoiceRoutineChange[] {
  const lines: VoiceRoutineChange[] = [];
  if (after.name.trim() !== before.name.trim()) {
    lines.push(routineLine('rename_routine', before.name, { newName: after.name.trim() }));
  }
  for (const session of after.sessions) {
    const old = before.sessions.find((s) => s.id === session.id);
    if (!old) {
      lines.push(routineLine('add_session', session.name));
      for (const e of session.exercises) lines.push(exerciseLine('add_exercise', session.name, e));
      continue;
    }
    if (old.name.trim() !== session.name.trim()) {
      lines.push(routineLine('rename_session', old.name, { newName: session.name.trim() }));
    }
    const matched = new Set<number>();
    /** [index before, index after] of each exercise kept, in the order after. */
    const pairs: [number, number][] = [];
    session.exercises.forEach((exercise, i) => {
      const j = old.exercises.findIndex(
        (o, k) => !matched.has(k) && exerciseKey(o) === exerciseKey(exercise),
      );
      if (j < 0) return;
      matched.add(j);
      pairs.push([j, i]);
    });
    old.exercises.forEach((o, k) => {
      if (!matched.has(k)) {
        lines.push(routineLine('remove_exercise', session.name, { exerciseLabel: o.label }));
      }
    });
    const keptAt = (i: number) => pairs.some(([, a]) => a === i);
    session.exercises.forEach((e, i) => {
      if (!keptAt(i)) lines.push(exerciseLine('add_exercise', session.name, e));
    });
    for (const [j, i] of pairs) {
      const now = session.exercises[i]!;
      if (!sameTarget(old.exercises[j]!, now)) {
        lines.push(exerciseLine('update_exercise', session.name, now));
      }
    }
    // A new order: those kept are not in their old order, or an exercise added sits above one kept
    // (an exercise added goes last unless moved).
    const lastKept = pairs.at(-1)?.[1] ?? -1;
    const addedAbove = session.exercises.some((_, i) => i < lastKept && !keptAt(i));
    if (addedAbove || pairs.some(([j], n) => n > 0 && j < pairs[n - 1]![0])) {
      lines.push(routineLine('reorder_session', session.name));
    }
  }
  for (const old of before.sessions) {
    if (!after.sessions.some((s) => s.id === old.id)) {
      lines.push(routineLine('remove_session', old.name));
    }
  }
  return lines;
}
