import type { Workout } from '@pt/contracts';
import { useEffect, useState } from 'react';
import { UndoToast } from '@/components/UndoToast';
import { useI18n } from './useI18n';
import { useTrainingActions } from './useTraining';

const UNDO_MS = 5000;

/** The one-tap effort of a workout (spec 039 AC17), with "Deshacer" for 5 s. Queued offline as any edit. */
export function useEffortAnswer() {
  const { t } = useI18n();
  const actions = useTrainingActions();
  const [answered, setAnswered] = useState<Workout | null>(null);
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setAnswered(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [answered]);
  return {
    answer(workout: Workout, rpe: number) {
      actions.update(workout, { sessionRpe: rpe });
      setAnswered(workout);
    },
    toast: answered ? (
      <UndoToast
        message={t.load.effort.saved}
        onUndo={() => {
          actions.update(answered, { sessionRpe: null });
          setAnswered(null);
        }}
      />
    ) : null,
  };
}
