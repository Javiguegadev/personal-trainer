import type {
  PlannedActivity,
  PlannedWorkout,
  Program,
  ProgramSession,
  Workout,
} from '@pt/contracts';
import { isoWeekday } from '../dates';
import { doneSessions, todayPlannedSessions } from '../plan/status';
import { nextProgramSession } from '../training/program';
import { typicalDay, type PlannedSlot } from '../week/typical';

/** The training still to be done today, as "Hoy toca …" names it (spec 039 AC5, AC19). */
export type NextTraining =
  | { type: 'planned'; planned: PlannedWorkout }
  | { type: 'routine'; session: ProgramSession }
  | { type: 'activity'; slot: PlannedSlot };

/**
 * The first pending session planned for today; without a plan for today, what the typical week has on this
 * weekday. A workout of the same kind logged or imported today does it, linked or not; another kind (a walk
 * on a gym day) does not. An activity without days is on no day in particular, so it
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
  const logged = workouts.filter((w) => w.localDate === today);
  if (planned.some((p) => p.localDate === today)) {
    const done = doneSessions(planned, workouts);
    const first = todayPlannedSessions(planned, workouts, today).find(
      (p) => !done.has(p.id) && !(p.kind === 'gym' && importedGym(logged)),
    );
    return first ? { type: 'planned', planned: first } : null;
  }
  const slot = typicalDay(
    { workBlocks: [], plannedActivities: input.activities },
    isoWeekday(today) as Parameters<typeof typicalDay>[1],
  ).training.find(({ kind }) =>
    kind === 'strength'
      ? !logged.some((w) => w.kind === 'gym') && !importedGym(logged)
      : !logged.some((w) => w.kind === kind),
  );
  if (!slot) return null;
  const session =
    slot.kind === 'strength' && program ? nextProgramSession(program, workouts) : null;
  return session ? { type: 'routine', session } : { type: 'activity', slot };
}

/**
 * The stores import a strength session as an activity of kind `other` (spec 027), as yoga or pilates: any of
 * them counts as today's gym, so nobody is asked to train twice.
 */
const importedGym = (logged: readonly Pick<Workout, 'kind' | 'importPlatform'>[]) =>
  logged.some((w) => w.kind === 'other' && w.importPlatform !== null);
