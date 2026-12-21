import {
  PLAN_LIMITS,
  type PlanContainer,
  type PlannedWorkout,
  type Program,
  type WorkoutProgramAiScheduleDay,
} from '@pt/contracts';
import { addDays, isoWeekday } from '../dates';
import type { PlanChanges } from './changes';
import { planHorizon } from './horizon';
import { isStaleRoutineLink } from './status';

/**
 * "Guardar programa" (spec 030 AC11, AC12): the program's sessions placed on its gym days from today
 * to the end of the planner's horizon, as one training container. A day that already has another
 * planned gym session keeps it; a session of the replaced routine is replaced (spec 013 AC11); a full
 * day is skipped. The undo removes what it placed and the container, and brings back what it replaced.
 */
export interface ProgramPlacementsInput {
  /** The routine being saved, after the user's edits (a removed session is not placed). */
  program: Pick<Program, 'sessions'>;
  schedule: readonly WorkoutProgramAiScheduleDay[];
  today: string;
  /** The planned sessions from today to the end of the horizon. */
  planned: readonly PlannedWorkout[];
  /** The `workout_program` job: origin `ai`; null for the fallback, a plan of the app (`menu`). */
  aiJobId: string | null;
  newId: () => string;
  recordedAt: string;
}

export interface ProgramPlacements {
  placed: PlannedWorkout[];
  /** Null when nothing was placed. */
  container: PlanContainer | null;
  changes: PlanChanges;
  undo: PlanChanges;
}

export function programPlacements(input: ProgramPlacementsInput): ProgramPlacements {
  const { program, today, recordedAt } = input;
  const { to } = planHorizon(today);
  const container: PlanContainer = {
    id: input.newId(),
    kind: 'training',
    origin: input.aiJobId === null ? 'menu' : 'ai',
    aiJobId: input.aiJobId,
    fromDate: today,
    toDate: to,
    recordedAt,
  };

  const placed: PlannedWorkout[] = [];
  const replaced: PlannedWorkout[] = [];
  for (let date = today; date <= to; date = addDays(date, 1)) {
    const day = input.schedule.find((d) => d.weekday === isoWeekday(date));
    const session = day && program.sessions.find((s) => s.id === day.sessionId);
    if (!day || !session) continue;
    const ofDay = input.planned.filter((p) => p.localDate === date);
    const gym = ofDay.filter((p) => p.kind === 'gym');
    const stale = gym.filter((p) => isStaleRoutineLink(p, program));
    if (gym.length > stale.length) continue;
    if (ofDay.length - stale.length >= PLAN_LIMITS.sessionsPerDayMax) continue;
    replaced.push(...stale);
    placed.push({
      id: input.newId(),
      localDate: date,
      startMinute: day.startMinute,
      kind: 'gym',
      activity: null,
      name: session.name,
      minutes: day.minutes,
      isMatch: false,
      programSessionId: session.id,
      repeatWorkoutId: null,
      recordedAt,
      containerId: container.id,
      origin: container.origin,
    });
  }

  const written = placed.length > 0 ? container : null;
  const deleteOf = (row: { id: string }) => ({ id: row.id, recordedAt });
  return {
    placed,
    container: written,
    changes: {
      mealItems: { upserts: [], deletes: [] },
      workouts: {
        upserts: placed,
        deletes: replaced.map(deleteOf),
        containers: written ? [written] : [],
      },
    },
    undo: {
      mealItems: { upserts: [], deletes: [] },
      workouts: {
        upserts: replaced.map((row) => ({ ...row, recordedAt })),
        deletes: placed.map(deleteOf),
        containerDeletes: written ? [deleteOf(written)] : [],
      },
    },
  };
}
