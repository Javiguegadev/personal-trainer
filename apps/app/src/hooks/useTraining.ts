import { saveWorkoutVariables } from '@pt/api-client';
import type {
  ActivityKindForLog,
  ActivityType,
  Exercise,
  ExerciseTracking,
  PlannedWorkout,
  Program,
  ProgramSession,
  VoiceOperation,
  Workout,
  WorkoutDraft,
} from '@pt/contracts';
import {
  adjustSessionForReadiness,
  canRewriteWorkout,
  draftToSession,
  editWorkout,
  exerciseName,
  lightenSession,
  liveExerciseFromDraft,
  newLiveExercise,
  repeatWorkout,
  resolvePlannedSession,
  sessionFromProgram,
  sessionToRequest,
  startSession,
  voiceWorkoutSession,
  workoutRecords,
  workoutToRequest,
  type LiveSession,
} from '@pt/core';
import { useMemo } from 'react';
import {
  useDeleteWorkout,
  useExerciseCatalog,
  useExerciseStats,
  useMe,
  useSaveWorkout,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { dispatchSession, readSession, setSession, type SessionSlot } from '@/lib/liveSession';
import { offerRecordToast } from '@/lib/recordToast';
import { draftStart } from '@/lib/trainingTime';
import { offerWorkoutUndo } from '@/lib/workoutUndo';
import { useAdaptation } from './useAdaptation';
import { useTodayReadiness } from './useCheckin';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/** An exercise chosen for a card: from the catalog, or created a moment ago (spec 012 AC7, AC12). */
export interface PickedExercise {
  id: string;
  label: string;
  tracking: ExerciseTracking;
}

/** The catalog and the stats, as lookups by id. Both are cached offline (spec 009 AC22). */
export function useExerciseLookups() {
  const catalog = useExerciseCatalog();
  const stats = useExerciseStats();
  const exercises = catalog.data?.exercises;
  const statsList = stats.data;
  const lookups = useMemo(
    () => ({
      exercises: exercises ?? [],
      exerciseById: new Map((exercises ?? []).map((e) => [e.id, e])),
      statsById: new Map((statsList ?? []).map((s) => [s.exerciseId, s])),
      statsList: statsList ?? [],
    }),
    [exercises, statsList],
  );
  return { catalog, stats, ...lookups };
}

/**
 * "Editar" on a gym workout of a voice command (spec 021 D26): the session editor's `voice` slot, filled
 * from the command, at the time said or the default start of a past session.
 */
export function useStartVoiceWorkout() {
  const { locale } = useI18n();
  const today = useToday();
  const { statsById } = useExerciseLookups();
  return (op: Extract<VoiceOperation, { kind: 'log_workout' }>) =>
    setSession(
      'voice',
      voiceWorkoutSession(op, {
        id: newId(),
        startedAt: draftStart(op.localDate, op.startTime, today, new Date()),
        stats: statsById,
        newId,
        locale,
      }),
    );
}

/**
 * Every write of the workout log (spec 009): sessions live in device storage until they are saved, then
 * one optimistic `PUT`, queued offline by `@pt/api-client` (AC22). Screens call these and move on.
 */
export function useTrainingActions() {
  const { locale } = useI18n();
  const today = useToday();
  const save = useSaveWorkout();
  const remove = useDeleteWorkout();
  const { exercises, statsById, statsList } = useExerciseLookups();
  const { readiness } = useTodayReadiness();
  const profile = useMe().data?.profile;
  const deload = useAdaptation(profile).data?.deload ?? null;
  // A session started live today fits the lighter week in course (spec 031 AC12) and then the day's
  // readiness (spec 011 AC7, AC10), once, at start: the sets are cut by one of them only.
  const fit = (session: LiveSession) =>
    adjustSessionForReadiness(
      lightenSession(session, deload, today, profile?.units ?? 'metric'),
      readiness,
      today,
    );

  const now = () => new Date().toISOString();
  const placement = () => ({ recordedAt: now(), today, locale });

  const write = (
    id: string,
    request: Parameters<typeof saveWorkoutVariables>[1],
    editing: Workout | null,
  ) => {
    const variables = saveWorkoutVariables(id, request, exercises, editing);
    save.mutate(variables);
    return variables.preview;
  };

  return {
    /** "Empezar entreno" (AC6); with a low readiness it carries the reason (spec 011 decision b). */
    startLive(): LiveSession {
      const session = fit(
        startSession({ id: newId(), localDate: today, startedAt: now(), mode: 'live' }),
      );
      setSession('live', session);
      return session;
    },
    /**
     * "Empezar" on a routine session (spec 010 AC18): prefilled from last time or the routine, with
     * one set less per exercise on a reduced or low day (spec 011 AC7).
     */
    startProgram(session: ProgramSession): LiveSession {
      const live = fit(
        sessionFromProgram(session, {
          id: newId(),
          localDate: today,
          startedAt: now(),
          stats: statsById,
          newId,
        }),
      );
      setSession('live', live);
      return live;
    },
    /**
     * "Empezar" (today, a live session) or "Registrar" (a past day, the past-session screen) on a planned
     * gym session (spec 013 AC15, AC17): its routine session, the workout it repeats, or an empty session
     * with its name. The workout will store the planned session; the rotation follows the workouts.
     * Returns the slot to open.
     */
    startPlanned(
      planned: PlannedWorkout,
      start: { mode: 'live' } | { mode: 'manual'; localDate: string; startedAt: string },
      program: Pick<Program, 'sessions'> | null,
      workouts: readonly Workout[],
    ): SessionSlot {
      const localDate = start.mode === 'live' ? today : start.localDate;
      const startedAt = start.mode === 'live' ? now() : start.startedAt;
      const base = { id: newId(), localDate, startedAt, stats: statsById, newId };
      const resolved = resolvePlannedSession(planned, program);
      const repeated =
        resolved.type === 'repeat' ? workouts.find((w) => w.id === resolved.workoutId) : undefined;
      let session: LiveSession;
      if (resolved.type === 'program') {
        session = sessionFromProgram(resolved.session, { ...base, mode: start.mode });
      } else if (repeated) {
        session = { ...repeatWorkout(repeated, base), mode: start.mode };
      } else {
        session = { ...startSession({ ...base, mode: start.mode }), name: planned.name };
      }
      session = { ...session, plannedWorkoutId: planned.id };
      const slot: SessionSlot = start.mode === 'live' ? 'live' : 'draft';
      setSession(slot, start.mode === 'live' ? fit(session) : session);
      return slot;
    },
    /** "Registrar entreno pasado" (AC17): the same screen without the rest timer. */
    startManual(localDate: string, startedAt: string): LiveSession {
      const session = startSession({ id: newId(), localDate, startedAt, mode: 'manual' });
      setSession('draft', session);
      return session;
    },
    /**
     * The gym draft of a sentence (spec 012 AC10, AC13): a past session in the `draft` slot, its sets
     * completed or marked, linked to the routine session it matches.
     */
    startFromDraft(
      draft: WorkoutDraft,
      startedAt: string,
      routine: { program: Pick<Program, 'sessions'>; nextSessionId: string | null } | null,
    ): LiveSession {
      const session = draftToSession(draft, {
        id: newId(),
        startedAt,
        stats: statsById,
        newId,
        locale,
        ...(routine ? { routine } : {}),
      });
      setSession('draft', session);
      return session;
    },
    /**
     * An exercise picked or just created for a mention the catalog lacked (spec 012 AC7): the sets said
     * move to it, checked against its tracking.
     */
    resolveMention(index: number, exercise: PickedExercise) {
      const session = readSession('draft');
      const mention = session?.textDraft?.unresolved[index];
      if (!session || !mention) return;
      dispatchSession('draft', {
        type: 'resolveMention',
        index,
        exercise: liveExerciseFromDraft({
          exercise,
          sets: mention.sets,
          stats: statsById.get(exercise.id) ?? null,
          newId,
          completedAt: session.startedAt,
        }),
      });
    },
    /** "Cambiar ejercicio" (spec 012 AC12). */
    replaceExercise(slot: SessionSlot, uid: string, exercise: PickedExercise) {
      dispatchSession(slot, {
        type: 'replaceExercise',
        uid,
        exercise,
        stats: statsById.get(exercise.id) ?? null,
      });
    },
    /** The id, name and tracking of an exercise of the catalog, in the user's language. */
    picked(exercise: Exercise): PickedExercise {
      return {
        id: exercise.id,
        label: exerciseName(exercise, locale),
        tracking: exercise.tracking,
      };
    },
    /** "Repetir" (AC18): a live session with the exercises and sets of a past one. */
    repeat(workout: Workout): LiveSession {
      const session = fit(
        repeatWorkout(workout, {
          id: newId(),
          localDate: today,
          startedAt: now(),
          stats: statsById,
          newId,
        }),
      );
      setSession('live', session);
      return session;
    },
    /** "Editar ejercicios y series" of a saved gym session (AC19). */
    edit(workout: Workout): LiveSession {
      const session = editWorkout(workout, { stats: statsById, newId });
      setSession('draft', session);
      return session;
    },
    /** The picker's choice (AC7): cards prefilled from last time. */
    addExercises(slot: SessionSlot, picked: readonly Exercise[]) {
      dispatchSession(slot, {
        type: 'addExercises',
        exercises: picked.map((exercise) =>
          newLiveExercise({
            exercise: {
              id: exercise.id,
              label: exerciseName(exercise, locale),
              tracking: exercise.tracking,
            },
            stats: statsById.get(exercise.id) ?? null,
            newId,
          }),
        ),
      });
    },
    /**
     * "Guardar" of the finish sheet (AC12): only the completed sets. Returns false when nothing was
     * completed. `editing` is the saved workout an edit started from (AC19). A past session (a sentence
     * draft and a planned session logged too) offers its new records (spec 024 AC4, D15): a live session
     * celebrated them set by set, and an edit holds its own old sets in the bests.
     */
    saveSession(
      slot: SessionSlot,
      finish: { minutes: number; sessionRpe: number | null; name: string | null },
      editing: Workout | null,
    ): boolean {
      const session = readSession(slot);
      if (!session) return false;
      const request = sessionToRequest(session, { ...finish, ...placement() });
      if (!request) return false;
      // `statsList` holds the bests of this render, before the save.
      const saved = write(session.id, request, editing);
      if (session.mode === 'manual') offerRecordToast(workoutRecords(statsList, [saved]));
      setSession(slot, null);
      return true;
    },
    discard(slot: SessionSlot) {
      setSession(slot, null);
    },
    /** AC16: an activity with one tap; `text` when it came from a sentence (spec 012 AC14). */
    saveActivity(input: {
      inputMethod: 'activity' | 'text';
      kind: ActivityKindForLog;
      activity: ActivityType | null;
      name: string | null;
      localDate: string;
      startedAt: string;
      minutes: number;
      sessionRpe: number | null;
      /** The planned activity it logs (spec 013 AC16). */
      plannedWorkoutId?: string | null;
    }) {
      write(newId(), { plannedWorkoutId: null, ...input, ...placement() }, null);
    },
    /** AC19: the day, duration, effort or name of a saved workout. */
    update(workout: Workout, changes: Parameters<typeof workoutToRequest>[2]) {
      const request = workoutToRequest(workout, placement(), changes);
      if (request) write(workout.id, request, workout);
    },
    /** AC19: deleted at once, with 5 seconds to undo instead of a confirmation. */
    remove(workout: Workout) {
      remove.mutate({ id: workout.id, recordedAt: now() });
      // A workout that cannot be written again cannot come back: its sheet asks first instead.
      if (canRewriteWorkout(workout)) offerWorkoutUndo(workout);
    },
    /** The undo writes the workout back with a later time, which wins over the delete (AC23). */
    restore(workout: Workout) {
      const request = workoutToRequest(workout, placement());
      if (request) write(workout.id, request, workout);
    },
  };
}
