import { workoutProgramUndo } from '@pt/api-client';
import { useExerciseLookups } from '@/hooks/useTraining';
import { useSaveWorkoutProgram } from '@/lib/api';
import { clearProgramUndo, useProgramUndo } from '@/lib/programUndo';
import { UndoToast } from './UndoToast';

/**
 * "Deshacer" of a saved AI program (spec 030 AC12), for 10 seconds on the screen the program screen
 * closed to: the new routine goes, the previous one and the planned sessions it replaced come back.
 */
export function ProgramUndoToast() {
  const offer = useProgramUndo();
  const program = useSaveWorkoutProgram();
  const { exercises } = useExerciseLookups();
  if (!offer) return null;
  return (
    <UndoToast
      message={offer.message}
      onUndo={() => {
        clearProgramUndo();
        program.undo(
          workoutProgramUndo(offer.saved, {
            recordedAt: new Date().toISOString(),
            locale: offer.locale,
            exercises,
          }),
          offer.locale,
        );
      }}
    />
  );
}
