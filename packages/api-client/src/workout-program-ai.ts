/**
 * The AI program on the device (spec 030). Starting it needs a connection: it is never paused, queued
 * or retried; the job is then followed with `useAiJob` (spec 028). "Guardar programa" is offline-safe:
 * the routine and its planned sessions are writes of the `training` queue, sent in order (the delete
 * of the routine it replaces, the new routine, the sessions that point at it). "Deshacer" sends the
 * reverse in the same queue.
 */
import {
  WorkoutProgramAiResultSchema,
  type AiJob,
  type AiJobFailure,
  type Locale,
  type PlannedWorkout,
  type Program,
  type WorkoutProgramAiReason,
  type WorkoutProgramAiRequest,
  type WorkoutProgramAiResult,
  type WorkoutProgramAiScheduleDay,
} from '@pt/contracts';
import {
  programPlacements,
  programToDraft,
  programToRequest,
  stampChanges,
  type LoggableExercise,
  type PlanChanges,
  type ProgramDraft,
  type ProgramPlacements,
} from '@pt/core';
import type { QueryClient } from '@tanstack/react-query';
import { aiJobCard, entitlementsKeys, setAiJob, type AiJobCard } from './ai-jobs';
import { isApiError, type ApiClient, type WorkoutProgramAiStartResult } from './client';
import { meKey, reviewKey } from './keys';
import { mealPlanAiFallback, type MealPlanAiFallback } from './meal-plan-ai';
import {
  saveProgramVariables,
  type DeleteProgramVariables,
  type SaveProgramVariables,
} from './training';

export const workoutProgramAiKeys = {
  /** The mutation of one start. */
  start: ['workout-program-ai', 'start'] as const,
};

/**
 * Why the AI program did not start: the plan has no AI programs, the profile gets none (AC4) or the
 * injury screen stops it (AC6), the screen is missing, the day's AI programs are used up, no
 * connection (a time-out too), anything else.
 */
export type WorkoutProgramAiStartFailure =
  | 'not_entitled'
  | 'programs_unavailable'
  | 'injury_screen_required'
  | 'ai_cap_reached'
  | 'network'
  | 'other';

export function workoutProgramAiStartFailure(error: unknown): WorkoutProgramAiStartFailure {
  for (const code of [
    'not_entitled',
    'programs_unavailable',
    'injury_screen_required',
    'ai_cap_reached',
  ] as const) {
    if (isApiError(error, code)) return code;
  }
  if (error instanceof TypeError || (error instanceof Error && error.name === 'ApiTimeoutError')) {
    return 'network';
  }
  return 'other';
}

/** The line of the starter routine shown in place of the AI program (AC13), as the AI menu's. */
export type WorkoutProgramAiFallback = MealPlanAiFallback;

export function workoutProgramAiFallback(
  failure:
    | Exclude<WorkoutProgramAiStartFailure, 'programs_unavailable' | 'injury_screen_required'>
    | AiJobFailure
    | null,
): WorkoutProgramAiFallback {
  return mealPlanAiFallback(failure);
}

/**
 * One start. A job (started now, by an earlier try, or already running) is cached for `useAiJob`, and
 * what is left today is read again (spec 028 AC10). A safety reply that raised a flag fetches `/me`
 * and the review again.
 */
export function workoutProgramAiStartMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    mutationKey: workoutProgramAiKeys.start,
    networkMode: 'always' as const,
    retry: false,
    mutationFn: (request: WorkoutProgramAiRequest) => api.startWorkoutProgramAi(request),
    onSuccess: async (result: WorkoutProgramAiStartResult) => {
      if (result.status === 'safety') {
        if (result.flagsChanged) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: meKey }),
            queryClient.invalidateQueries({ queryKey: reviewKey }),
          ]);
        }
        return;
      }
      setAiJob(queryClient, result.job);
      await queryClient.invalidateQueries({ queryKey: entitlementsKeys.entitlements });
    },
  };
}

/** A finished `workout_program` job's result, or null (running, failed, or not of this kind). */
export function workoutProgramAiResultOf(job: AiJob | undefined): WorkoutProgramAiResult | null {
  if (!job || job.kind !== 'workout_program' || job.status !== 'succeeded') return null;
  const parsed = WorkoutProgramAiResultSchema.safeParse(job.result);
  return parsed.success ? parsed.data : null;
}

/** The AI program Today tells about (AC8): see `aiJobCard`. */
export type WorkoutProgramJobCard = AiJobCard<WorkoutProgramAiResult>;

export function workoutProgramJobCard(
  unseen: readonly AiJob[] | undefined,
  followed: AiJob | undefined,
): WorkoutProgramJobCard | null {
  return aiJobCard('workout_program', workoutProgramAiResultOf, unseen, followed);
}

/** What the preview edits (AC10): the routine draft, its gym days and a reason per session. */
export interface WorkoutProgramProposal {
  draft: ProgramDraft;
  schedule: WorkoutProgramAiScheduleDay[];
  reasons: WorkoutProgramAiReason[];
}

/**
 * The preview's draft of a result, the AI's (origin `ai` with its job) or the starter routine's
 * fallback (origin `template`, `jobId` null). The routine and its sessions get new ids, and the
 * schedule and reasons follow them: a job's result can be saved again after an undo, and a session id
 * belongs to one routine only.
 */
export function workoutProgramProposal(
  result: Pick<WorkoutProgramAiResult, 'program' | 'schedule' | 'reasons'>,
  options: { jobId: string | null; newId: () => string },
): WorkoutProgramProposal {
  const ids = new Map(result.program.sessions.map((s) => [s.id, options.newId()]));
  const idOf = (id: string) => ids.get(id) ?? id;
  return {
    draft: {
      id: options.newId(),
      name: result.program.name,
      origin: options.jobId === null ? 'template' : 'ai',
      templateKey: null,
      aiJobId: options.jobId,
      sessions: result.program.sessions.map((s) => ({
        id: idOf(s.id),
        name: s.name,
        exercises: s.exercises.map((e) => ({ ...e })),
      })),
    },
    schedule: result.schedule.map((d) => ({ ...d, sessionId: idOf(d.sessionId) })),
    reasons: result.reasons.map((r) => ({ ...r, sessionId: idOf(r.sessionId) })),
  };
}

export interface WorkoutProgramSaveInput {
  /** The routine as the user left it in the preview. */
  draft: ProgramDraft;
  schedule: readonly WorkoutProgramAiScheduleDay[];
  /** The routine it replaces (AC11: "Tu rutina actual se borrará"). */
  previous: Program | null;
  /** The planned sessions the device has (`usePlan`). */
  planned: readonly PlannedWorkout[];
  /** The exercises the device knows (the cached catalog and the user's own). */
  exercises: readonly LoggableExercise[];
  today: string;
  locale: Locale;
  recordedAt: string;
  newId: () => string;
}

/** "Guardar programa" (AC11): the writes in the order they are sent, and what the undo needs. */
export interface WorkoutProgramSave {
  deletePrevious: DeleteProgramVariables | null;
  save: SaveProgramVariables;
  /** The planned sessions and the container; `changes` is empty when no day was placed. */
  placements: ProgramPlacements;
  previous: Program | null;
}

export function workoutProgramSave(input: WorkoutProgramSaveInput): WorkoutProgramSave {
  const { draft, recordedAt } = input;
  const program: Program = { ...draft, recordedAt };
  const save = saveProgramVariables(
    draft.id,
    programToRequest(draft, { recordedAt, locale: input.locale }),
    input.exercises,
    program,
  );
  const placements = programPlacements({
    program: save.preview,
    schedule: input.schedule,
    today: input.today,
    planned: input.planned.filter((p) => p.localDate >= input.today),
    aiJobId: draft.origin === 'ai' ? draft.aiJobId : null,
    newId: input.newId,
    recordedAt,
  });
  return {
    deletePrevious: input.previous ? { id: input.previous.id, recordedAt } : null,
    save,
    placements,
    previous: input.previous,
  };
}

/** "Deshacer" (AC12): the writes in the order they are sent. */
export interface WorkoutProgramUndo {
  deleteNew: DeleteProgramVariables;
  /** The previous routine again (a newer write brings its tombstone back, spec 010 AC22). */
  restorePrevious: SaveProgramVariables | null;
  plan: PlanChanges;
}

export function workoutProgramUndo(
  saved: WorkoutProgramSave,
  options: { recordedAt: string; locale: Locale; exercises: readonly LoggableExercise[] },
): WorkoutProgramUndo {
  const { recordedAt } = options;
  const previous = saved.previous;
  return {
    deleteNew: { id: saved.save.id, recordedAt },
    restorePrevious: previous
      ? saveProgramVariables(
          previous.id,
          programToRequest(programToDraft(previous), { recordedAt, locale: options.locale }),
          options.exercises,
          previous,
        )
      : null,
    plan: stampChanges(saved.placements.undo, recordedAt),
  };
}
