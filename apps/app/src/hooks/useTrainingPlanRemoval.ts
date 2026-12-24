import type { PlanContainer, PlannedWorkout } from '@pt/contracts';
import { formatShortDate, removeTrainingContainerChanges, type PlanChanges } from '@pt/core';
import { usePlan, useWorkouts } from '@/lib/api';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/** "Quitar este plan" of a planned session (spec 030 AC12), or null when it has nothing to remove. */
export interface TrainingPlanRemoval {
  container: PlanContainer;
  /** How many planned sessions it removes. */
  count: number;
  /** "Se quitarán 9 sesiones pendientes del plan con IA del 21 dic al 17 ene. Tu rutina…" */
  body: string;
  /** Built at the tap, so its time is the tap's. */
  build: (recordedAt: string) => { changes: PlanChanges; undo: PlanChanges };
}

/**
 * The live training plan of `session` and its pending sessions from today on: those a workout already
 * did, the past days and the sessions added by hand stay, and so does the routine. Null when the session
 * has no live training container, or nothing of it is pending (the action is hidden).
 */
export function useTrainingPlanRemoval(session: PlannedWorkout | null): TrainingPlanRemoval | null {
  const { t, format, locale } = useI18n();
  const today = useToday();
  const plan = usePlan(today);
  const log = useWorkouts(today);
  const container = session
    ? plan.data?.containers?.find((c) => c.id === session.containerId && c.kind === 'training')
    : undefined;
  if (!container || !plan.data) return null;
  const sessions = plan.data.workouts;
  const workouts = log.data ?? [];
  const { count } = removeTrainingContainerChanges(container, sessions, workouts, today, '');
  if (count === 0) return null;
  const r = t.plan.removePlan;
  const m = t.plan.removeMenu;
  const from = container.fromDate < today ? today : container.fromDate;
  const days =
    from === container.toDate
      ? format(m.oneDay, { day: formatShortDate(from, locale) })
      : format(m.range, {
          from: formatShortDate(from, locale),
          to: formatShortDate(container.toDate, locale),
        });
  const name = container.origin === 'ai' ? r.planAi : r.planStarter;
  return {
    container,
    count,
    body:
      count === 1
        ? format(r.bodyOne, { plan: name, days })
        : format(r.bodyOther, { count: String(count), plan: name, days }),
    build: (recordedAt) => {
      const { changes, undo } = removeTrainingContainerChanges(
        container,
        sessions,
        workouts,
        today,
        recordedAt,
      );
      return { changes, undo };
    },
  };
}
