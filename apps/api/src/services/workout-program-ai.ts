import { randomUUID } from 'node:crypto';
import {
  PROGRAM_AI_LIMITS,
  WEIGHT_LIMITS,
  WorkoutProgramAiResultSchema,
  type Exercise,
  type InjuryScreenResult,
  type Locale,
  type MemoryNote,
  type Profile,
  type SafetyFlag,
  type Workout,
  type WorkoutProgramAiOutput,
  type WorkoutProgramAiRequest,
  type WorkoutProgramAiResult,
  type WorkoutProgramAiSafetyResponse,
  type WorkoutProgramAiSlice,
} from '@pt/contracts';
import {
  addDays,
  frequentExerciseKeys,
  voiceSafetyKind,
  voiceSafetyRaisesSoftStop,
  workoutProgramAiOffered,
  workoutProgramAiSlice,
  workoutProgramFromAi,
  type WorkoutProgramAiRequestBody,
} from '@pt/core';
import type { AuthUser, Deps } from '../deps';
import { AiJobInvalidOutput, startAiJob, type StartAiJobResult } from './ai-jobs';
import { planOf, premiumCap } from './entitlements';
import { memoryNotes } from './memory';
import { raiseEdSoftStop } from './safety';
import { effectiveMe } from './targets';
import type { ExerciseCatalog } from './training';

/**
 * The AI workout program (spec 030): `POST /me/workout-programs/ai` checks the plan, the profile, the
 * injury screen and the preference, builds the slice (`workoutProgramAiSlice`), and starts a
 * `workout_program` job (spec 028) whose work asks Claude for the program and lets `@pt/core` check and
 * repair it (AC9). Nothing is written here: "Guardar programa" is the routine and planner writes.
 */
export type WorkoutProgramAiStart =
  | StartAiJobResult
  /** 200: the preference has a safety term (spec 021 D8); no job, no use of the cap. */
  | { status: 'safety'; response: WorkoutProgramAiSafetyResponse }
  /** 403 `programs_unavailable`: `pregnancy`, `ed_soft_stop` (AC4) or a `stop` of the screen (AC6). */
  | { status: 'programs_unavailable' }
  /** 400 `injury_screen_required` (AC6). */
  | { status: 'screen_required' }
  /** 400: no strength activity in the typical week (AC1). */
  | { status: 'no_gym_days' };

type WorkoutProgramAiDeps = Pick<
  Deps,
  | 'store'
  | 'now'
  | 'premiumAiAccess'
  | 'aiDailyBudgetUsd'
  | 'monitor'
  | 'background'
  | 'push'
  | 'chooseWorkoutProgram'
>;

/** The names `core` gives a program or a session the model left empty or wrote with a blocked word. */
const DEFAULT_NAMES: Record<Locale, { program: string; session: (index: number) => string }> = {
  es: { program: 'Programa con IA', session: (i) => `Sesión ${'ABCDEF'[i] ?? i + 1}` },
  en: { program: 'AI program', session: (i) => `Session ${'ABCDEF'[i] ?? i + 1}` },
};

/** What the program reads besides the request (the service reads it; the eval builds it). */
export interface WorkoutProgramAiData {
  profile: Pick<
    Profile,
    'goal' | 'trainingFocus' | 'birthDate' | 'safetyFlags' | 'plannedActivities' | 'week'
  >;
  catalog: readonly Exercise[];
  /** The workouts of the frequent exercises' window. */
  workouts: readonly Pick<Workout, 'localDate' | 'exercises'>[];
  /** The confirmed memories (spec 032 AC14); core keeps the ones a program reads. */
  memories?: readonly MemoryNote[];
}

export type WorkoutProgramAiPrepared =
  | { type: 'unavailable' | 'no_gym_days' | 'screen_required' }
  | { type: 'stop'; injury: InjuryScreenResult }
  | { type: 'ok'; slice: WorkoutProgramAiSlice; injury: InjuryScreenResult };

/** The slice as the job's snapshot (AC15), with the frequent exercises of the last 8 weeks. */
export function prepareWorkoutProgramAi(
  request: WorkoutProgramAiRequestBody,
  data: WorkoutProgramAiData,
): WorkoutProgramAiPrepared {
  const entries = data.workouts.flatMap((w) =>
    w.exercises.map((e) => ({ exerciseId: e.exerciseId, localDate: w.localDate })),
  );
  return workoutProgramAiSlice({
    profile: data.profile,
    request,
    catalog: data.catalog,
    frequentExercises: frequentExerciseKeys(entries, data.catalog),
    memories: data.memories,
  });
}

/**
 * The job's result from the model's answer (AC9): core drops, clamps, trims, caps and places. Throws
 * `AiJobInvalidOutput` when the answer is invalid (AC13: the app shows the fallback).
 */
export function workoutProgramAiResult(input: {
  request: WorkoutProgramAiRequestBody;
  slice: WorkoutProgramAiSlice;
  injury: InjuryScreenResult;
  output: WorkoutProgramAiOutput;
  catalog: readonly Exercise[];
  flags: readonly SafetyFlag[];
  newId?: () => string;
}): WorkoutProgramAiResult {
  const result = workoutProgramFromAi({
    slice: input.slice,
    request: input.request,
    injury: input.injury,
    output: input.output,
    catalog: input.catalog,
    flags: input.flags,
    names: DEFAULT_NAMES[input.slice.locale],
    newId: input.newId ?? randomUUID,
  });
  const parsed = WorkoutProgramAiResultSchema.safeParse(result);
  if (!result || !parsed.success) throw new AiJobInvalidOutput();
  return parsed.data;
}

export function createWorkoutProgramAi(
  deps: WorkoutProgramAiDeps,
  sources: { getExerciseCatalog: () => Promise<ExerciseCatalog> },
) {
  return async function startWorkoutProgramAi(
    user: AuthUser,
    request: WorkoutProgramAiRequest,
  ): Promise<WorkoutProgramAiStart> {
    const { userId } = user;
    // Spec 028 AC9: a plan without the feature is 403 before anything else.
    const plan = await planOf(deps, user);
    if ((await premiumCap(deps, userId, plan, 'workout_program')).cap === 0) {
      return { status: 'not_entitled' };
    }

    const me = await effectiveMe(deps, userId);
    const profile = me.profile;
    // AC4: before the cap and the preference.
    if (!profile || !workoutProgramAiOffered(profile.safetyFlags)) {
      return { status: 'programs_unavailable' };
    }
    const today = request.localDate;

    // A preference with a safety term gets the assistant's fixed reply and no job (spec 021 D8). The
    // check runs before the cap, so it never spends a use (spec 028 Safety).
    const termKind = voiceSafetyKind(request.preference);
    if (termKind) {
      const flagsChanged = voiceSafetyRaisesSoftStop(termKind)
        ? await raiseEdSoftStop(
            deps,
            userId,
            today,
            await deps.store.listWeights(
              userId,
              addDays(today, -(WEIGHT_LIMITS.listDaysMax - 1)),
              today,
            ),
          )
        : false;
      return { status: 'safety', response: { status: 'safety', kind: termKind, flagsChanged } };
    }

    const { clientRequestId, ...asked } = request;
    const [catalog, workouts, memories] = await Promise.all([
      sources.getExerciseCatalog(),
      deps.store.listWorkouts(
        userId,
        addDays(today, -(PROGRAM_AI_LIMITS.frequentExercisesDays - 1)),
        today,
      ),
      memoryNotes(deps, userId),
    ]);
    const prepared = prepareWorkoutProgramAi(asked, {
      profile,
      catalog: catalog.exercises,
      workouts,
      memories,
    });
    switch (prepared.type) {
      case 'unavailable':
      case 'stop':
        return { status: 'programs_unavailable' };
      case 'screen_required':
        return { status: 'screen_required' };
      case 'no_gym_days':
        return { status: 'no_gym_days' };
    }
    const { slice, injury } = prepared;
    const flags = profile.safetyFlags;

    return startAiJob(
      deps,
      user,
      'workout_program',
      { clientRequestId, input: asked, snapshot: slice },
      async (context) => {
        await context.setStep('choosing');
        const { output, usage } = await deps.chooseWorkoutProgram({
          slice,
          flags,
          signal: context.signal,
        });
        await context.recordCall(usage);
        await context.setStep('checking');
        // The catalog of the check is the current one: an exercise removed meanwhile is dropped.
        const current = await sources.getExerciseCatalog();
        return workoutProgramAiResult({
          request: asked,
          slice,
          injury,
          output,
          catalog: current.exercises,
          flags,
        });
      },
    );
  };
}
