import type { ProgramExercise } from '@pt/contracts';
import { formatDuration } from '@pt/core';
import { useI18n } from './useI18n';

/** The target of a routine's exercise (spec 010 AC17): "3 series", "3 × 8–12", "3 × 0:45". */
export function useProgramText() {
  const { t, format } = useI18n();
  const e = t.routine.editor;
  return {
    target: (exercise: ProgramExercise) => {
      if (exercise.repsMin !== null && exercise.repsMax !== null) {
        return exercise.repsMin === exercise.repsMax
          ? format(e.targetRepsOne, { sets: exercise.sets, reps: exercise.repsMin })
          : format(e.targetReps, {
              sets: exercise.sets,
              min: exercise.repsMin,
              max: exercise.repsMax,
            });
      }
      if (exercise.tracking === 'duration' && exercise.durationS !== null) {
        return format(e.targetTime, {
          sets: exercise.sets,
          time: formatDuration(exercise.durationS),
        });
      }
      return format(e.targetSets, { sets: exercise.sets });
    },
  };
}
