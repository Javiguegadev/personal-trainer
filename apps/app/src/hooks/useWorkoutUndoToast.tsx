import { UndoToast } from '@/components/UndoToast';
import { clearWorkoutUndo, useWorkoutUndo } from '@/lib/workoutUndo';
import { useI18n } from './useI18n';
import { useTrainingActions } from './useTraining';

/** "Entreno borrado" with "Deshacer" (spec 009 AC19), on the screen under the one that deleted it. */
export function useWorkoutUndoToast() {
  const { t } = useI18n();
  const actions = useTrainingActions();
  const undo = useWorkoutUndo();
  return undo ? (
    <UndoToast
      message={t.training.deleted}
      onUndo={() => {
        actions.restore(undo);
        clearWorkoutUndo();
      }}
    />
  ) : null;
}
