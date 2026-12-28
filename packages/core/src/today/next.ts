import type {
  PlannedActivity,
  PlannedWorkout,
  Program,
  ProgramSession,
  Workout,
} from '@pt/contracts';
import { isoWeekday } from '../dates';
import { todayPlannedSessions } from '../plan/status';
import { nextProgramSession } from '../training/program';
import { typicalDay, type PlannedSlot } from '../week/typical';

/** The training still to be done today, as "Hoy toca …" names it (spec 039 AC5, AC19). */
export type NextTraining =
  | { type: 'planned'; planned: PlannedWorkout }
  | { type: 'routine'; session: ProgramSession }
  | { type: 'activity'; slot: PlannedSlot };

/**
 * The first pending session planned for today; without a plan for today, what the typical week has on this
 * weekday, unless something was logged already. An activity without days is on no day in particular, so it
 * never makes today a training day here.
 */
export function nextTrainingToday(input: {
  today: string;
  activities: readonly PlannedActivity[];
  program: Pick<Program, 'sessions'> | null;
  workouts: readonly Workout[];
  planned: readonly PlannedWorkout[];
}): NextTraining | null {
  const { today, program, workouts, planned } = input;
  if (planned.some((p) => p.localDate === today)) {
    const [first] = todayPlannedSessions(planned, workouts, today);
    return first ? { type: 'planned', planned: first } : null;
  }
  if (workouts.some((w) => w.localDate === today)) return null;
  const [slot] = typicalDay(
    { workBlocks: [], plannedActivities: input.activities },
    isoWeekday(today) as Parameters<typeof typicalDay>[1],
  ).training;
  if (!slot) return null;
  const session =
    slot.kind === 'strength' && program ? nextProgramSession(program, workouts) : null;
  return session ? { type: 'routine', session } : { type: 'activity', slot };
}
