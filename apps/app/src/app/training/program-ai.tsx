import {
  isApiError,
  workoutProgramAiFallback,
  workoutProgramAiResultOf,
  workoutProgramAiStartFailure,
  workoutProgramProposal,
  workoutProgramSave,
  type WorkoutProgramAiFallback,
} from '@pt/api-client';
import type {
  AiJob,
  Profile,
  ProgramExercise,
  VoiceSafetyKind,
  WorkoutProgramAiReason,
  WorkoutProgramAiResult,
  WorkoutProgramAiScheduleDay,
} from '@pt/contracts';
import {
  allowedExercises,
  type ProgramDraft,
  canSaveProgram,
  DEFAULT_TRAINING_FOCUS,
  fallbackProgram,
  formatShortDate,
  injuryScreen,
  injuryScreenRequired,
  programGym,
  routineSafety,
  workoutProgramAiOffered,
  type WorkoutProgramAiRequestBody,
} from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { FixedReply } from '@/components/FixedReply';
import {
  InjuryScreenFields,
  injuryAnswers,
  type InjuryScreenDraft,
} from '@/components/InjuryScreenFields';
import { MealPlanAiWaiting } from '@/components/MealPlanAiWaiting';
import { MemorySuggestion } from '@/components/MemorySuggestion';
import { Notice } from '@/components/Notice';
import { ProgramAiForm, type ProgramAiFormValues } from '@/components/ProgramAiForm';
import { ProgramAiPreview } from '@/components/ProgramAiPreview';
import { SafetyNotices } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { SupportReply } from '@/components/SupportReply';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/hooks/useI18n';
import { useMemorySuggestion } from '@/hooks/useMemorySuggestion';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useExerciseLookups } from '@/hooks/useTraining';
import {
  useAiJob,
  useCancelAiJob,
  useEntitlements,
  useMarkAiJobSeen,
  useMe,
  usePlan,
  useProgram,
  useSaveTrainingProfile,
  useSaveWorkoutProgram,
  useStartWorkoutProgramAi,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { followProgramJob, forgetProgramJob } from '@/lib/programJob';
import { offerProgramUndo } from '@/lib/programUndo';
import { dispatchRoutineDraft, setRoutineDraft, useRoutineDraft } from '@/lib/routineDraft';
import { profileActivities } from '@/lib/week';

/** The preview's program: the job's result (or the fallback's) with the draft's ids. */
interface Proposal {
  result: WorkoutProgramAiResult;
  /** The routine as the preview opens it; the user's edits live in `routineDraft`. */
  draft: ProgramDraft;
  schedule: WorkoutProgramAiScheduleDay[];
  reasons: WorkoutProgramAiReason[];
  /** The job the program came from (origin `ai`); null: the starter routine's fallback. */
  jobId: string | null;
  /** Why the starter routine is shown in place of the AI's (AC13). */
  fallback: WorkoutProgramAiFallback | null;
  /** A finished job shown here, as its program or its fallback: marked seen (spec 028 AC4). */
  seenJobId: string | null;
}

/** The AI program being asked: its job once the start answered (null until then). */
interface AiRun {
  kind: 'ai';
  /** Null for a job opened from Today (`?job=`). */
  request: WorkoutProgramAiRequestBody | null;
  jobId: string | null;
  /** The start found a program already being prepared (409 `job_running`). */
  joined: boolean;
}

type Phase =
  | { kind: 'form'; notice: string | null }
  | AiRun
  | { kind: 'safety'; safety: VoiceSafetyKind }
  | { kind: 'proposal'; proposal: Proposal };

/**
 * "Crear programa con IA" (spec 030): the form with the injury screen (AC2–AC6), the job's wait in steps
 * (AC8), and the preview with the routine in the editor (AC10) or the starter routine when the AI's
 * cannot be had (AC13); "Guardar programa" stores the routine and plans its sessions in one queued
 * write with a 10-second undo (AC11, AC12). Never offered with pregnancy or `ed_soft_stop` (AC4).
 * `?job=` comes from Today's card: that program's wait or its preview.
 */
export default function ProgramAiRoute() {
  const me = useMe();
  const { job } = useLocalSearchParams<{ job?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  return <ProgramAiScreen profile={me.data.profile} openJobId={job ?? null} />;
}

function ProgramAiScreen({ profile, openJobId }: { profile: Profile; openJobId: string | null }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const today = useToday();
  const online = useOnline();
  const authState = useAuth();
  const userId = authState.status === 'signedIn' ? authState.session.userId : null;
  const me = useMe();
  const entitlements = useEntitlements();
  const startAi = useStartWorkoutProgramAi();
  const cancelJob = useCancelAiJob();
  const memory = useMemorySuggestion();
  const { mutate: markSeen } = useMarkAiJobSeen();
  const saveTrainingProfile = useSaveTrainingProfile();
  const { mutate: forgetAreas } = saveTrainingProfile;
  const program = useSaveWorkoutProgram();
  const current = useProgram();
  const plan = usePlan(today);
  const { catalog, exercises, exerciseById } = useExerciseLookups();
  const softStop = useSoftStop(me.data?.softStop ?? null);
  const draft = useRoutineDraft();
  const a = t.programAi;
  const r = t.routine;
  const flags = profile.safetyFlags;

  const [values, setValues] = useState<ProgramAiFormValues>({
    experience: profile.trainingExperience,
    equipment: profile.equipmentAccess,
    preference: '',
  });
  const [injury, setInjury] = useState<InjuryScreenDraft>({
    bothering: null,
    areas: [...profile.injuryAreas],
    signs: [],
    willSeeProfessional: null,
  });
  const [phase, setPhase] = useState<Phase>(() =>
    openJobId
      ? { kind: 'ai', request: null, jobId: openJobId, joined: false }
      : { kind: 'form', notice: null },
  );
  const [confirm, setConfirm] = useState<string | null>(null);
  /** The API refused the program (`programs_unavailable`): `/me` is read again for the reason. */
  const [refused, setRefused] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const job = useAiJob(phase.kind === 'ai' ? phase.jobId : null);

  // The draft lives while this screen does: the picker adds to it, and "Mi rutina" never opens on it.
  useEffect(() => () => setRoutineDraft(null), []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/training'));
  const gym = programGym(profileActivities(profile));
  const allowance = entitlements.data?.features.workout_program;
  const declaresInjury = flags.includes('injury');
  const answers = declaresInjury ? injuryAnswers(injury) : null;
  const allowedCount = (areas: Parameters<typeof allowedExercises>[2]) =>
    allowedExercises(exercises, values.equipment ?? 'full_gym', areas).length;
  const screen = declaresInjury && answers ? injuryScreen({ flags, answers, allowedCount }) : null;

  // A stop stores no areas, so the ones of an older screen must not stand for today's pain (spec 033 D12).
  // Without exercises yet every answer would look like a stop. Once per stop: a refused save is not
  // tried again in a loop.
  const stoppedNow = exercises.length > 0 && screen?.outcome === 'stop';
  const forgotAreas = useRef(false);
  useEffect(() => {
    if (!stoppedNow) {
      forgotAreas.current = false;
      return;
    }
    const { trainingExperience: experience, equipmentAccess: equipment, injuryAreas } = profile;
    if (forgotAreas.current || injuryAreas.length === 0 || !userId || !experience || !equipment) {
      return;
    }
    forgotAreas.current = true;
    forgetAreas({ id: userId, update: { experience, equipment, injuryAreas: [] } });
  }, [stoppedNow, profile, userId, forgetAreas]);

  /** The request of the form as it is now; null while a needed answer is missing. */
  const requestBody = (): WorkoutProgramAiRequestBody | null => {
    if (!values.experience || !values.equipment) return null;
    if (injuryScreenRequired(flags, answers)) return null;
    return {
      experience: values.experience,
      equipment: values.equipment,
      injury: answers,
      preference: values.preference.trim(),
      locale,
      localDate: today,
    };
  };

  const proposalPhase = (
    result: WorkoutProgramAiResult,
    jobId: string | null,
    fallback: WorkoutProgramAiFallback | null,
    seenJobId: string | null,
  ): Phase => {
    const proposal = workoutProgramProposal(result, { jobId, newId });
    return {
      kind: 'proposal',
      proposal: {
        result,
        draft: proposal.draft,
        schedule: proposal.schedule,
        reasons: proposal.reasons,
        jobId,
        fallback,
        seenJobId,
      },
    };
  };

  /** The starter routine for the same answers, in place of the AI's (AC13); the form without one. */
  const fallbackPhase = (
    request: WorkoutProgramAiRequestBody | null,
    fallback: WorkoutProgramAiFallback,
    seenJobId: string | null = null,
  ): Phase => {
    const result = request
      ? fallbackProgram({
          profile,
          request,
          catalog: exercises,
          routineNames: {
            program: (key) => r.templates[key],
            session: (key) => r.sessions[key],
          },
          newId,
        })
      : null;
    if (!result) return { kind: 'form', notice: a.noFallback };
    return proposalPhase(result, null, fallback, seenJobId);
  };

  /** What a finished job leads to: its program, the starter routine with a line, or the form. */
  const afterJob = (run: AiRun, finished: AiJob): Phase => {
    if (finished.status === 'cancelled') return { kind: 'form', notice: null };
    const result = workoutProgramAiResultOf(finished);
    if (result) return proposalPhase(result, finished.id, null, finished.id);
    const failure = finished.status === 'failed' ? finished.failure : null;
    return fallbackPhase(
      run.request ?? requestBody(),
      workoutProgramAiFallback(failure),
      finished.id,
    );
  };

  // The followed job finished: its outcome replaces the wait, once (state derived during render).
  const finished =
    phase.kind === 'ai' &&
    phase.jobId !== null &&
    job.data?.id === phase.jobId &&
    job.data.status !== 'running'
      ? job.data
      : null;
  if (phase.kind === 'ai' && finished) {
    setCancelError(false);
    setPhase(afterJob(phase, finished));
  }
  // A job opened from Today that the API no longer has (a refusal, not a lost connection).
  const gone =
    phase.kind === 'ai' &&
    phase.request === null &&
    job.isError &&
    isApiError(job.error) &&
    job.error.status < 500;
  if (gone) setPhase({ kind: 'form', notice: a.jobFailed });

  // A new preview puts its routine in the editor's draft, where the picker adds to it.
  const shown = phase.kind === 'proposal' ? phase.proposal : null;
  useEffect(() => {
    if (!shown) return;
    setRoutineDraft(shown.draft);
  }, [shown]);

  // A finished job shown here leaves the unseen list (spec 028 AC4): Today offers it no more.
  const seenJobId = phase.kind === 'proposal' ? phase.proposal.seenJobId : null;
  useEffect(() => {
    if (!seenJobId) return;
    markSeen(seenJobId);
    forgetProgramJob(seenJobId);
  }, [seenJobId, markSeen]);

  if (phase.kind === 'safety') {
    return (
      <Screen
        testID="program-ai-safety"
        footer={
          <Button
            variant="ghost"
            label={a.back}
            onPress={() => setPhase({ kind: 'form', notice: null })}
            testID="program-ai-safety-back"
          />
        }
      >
        {phase.safety === 'pregnancy' ? (
          <FixedReply kind="pregnancy" />
        ) : (
          <SupportReply
            kind={phase.safety}
            onUndo={
              softStop?.undo
                ? () => router.push({ pathname: '/settings/numbers', params: { kind: 'undo' } })
                : undefined
            }
          />
        )}
      </Screen>
    );
  }

  // AC4: pregnancy keeps the starter rule of spec 010; `ed_soft_stop` or the API's refusal, a line.
  if (flags.includes('pregnancy')) {
    return (
      <Screen
        testID="program-ai-unavailable"
        footer={<Button variant="ghost" label={a.cancel} onPress={close} />}
      >
        <Notice tone="info" message={r.wizard.pregnancy} />
        <Button
          variant="secondary"
          label={r.create}
          onPress={() => router.replace('/training/routine/new')}
        />
      </Screen>
    );
  }
  if (!workoutProgramAiOffered(flags) || refused || allowance?.cap === 0) {
    return (
      <Screen
        testID="program-ai-unavailable"
        footer={<Button variant="ghost" label={a.cancel} onPress={close} />}
      >
        <Notice
          tone="info"
          message={allowance?.cap === 0 && !refused ? a.notEntitled : a.unavailable}
        />
      </Screen>
    );
  }

  if (phase.kind === 'ai') {
    const { jobId, request } = phase;
    return (
      <MealPlanAiWaiting
        copy={a.waiting}
        idPrefix="program-ai"
        step={job.data?.step ?? 'reading'}
        joined={phase.joined}
        offline={jobId !== null && (!online || job.isError)}
        onCancel={
          jobId === null
            ? null
            : () => {
                setCancelError(false);
                cancelJob.mutate(jobId, {
                  onSuccess: (cancelled) => {
                    markSeen(cancelled.id);
                    forgetProgramJob(cancelled.id);
                  },
                  onError: (error) => {
                    if (isApiError(error, 'job_finished')) void job.refetch();
                    else setCancelError(true);
                  },
                });
              }
        }
        onLeave={() => router.dismissTo('/')}
        cancelling={cancelJob.isPending}
        cancelError={cancelError}
        onWithoutAi={request ? () => setPhase(fallbackPhase(request, 'network')) : null}
      >
        <MemorySuggestion found={memory.found} />
      </MealPlanAiWaiting>
    );
  }

  if (phase.kind === 'proposal') {
    const { proposal } = phase;
    // Until the effect above ran, the preview's own routine.
    const editing = draft?.id === proposal.draft.id ? draft : proposal.draft;
    const { result } = proposal;
    const p = a.preview;
    const areas = result.injury.areas;
    const exerciseNote = (exercise: ProgramExercise) => {
      const loaded = exercise.exerciseId
        ? exerciseById.get(exercise.exerciseId)?.loadAreas.find((area) => areas.includes(area))
        : undefined;
      return loaded ? format(p.loads, { area: a.injury.areaNouns[loaded] }) : null;
    };
    const build = (recordedAt: string) =>
      workoutProgramSave({
        draft: editing,
        schedule: proposal.schedule,
        previous: current.data ?? null,
        planned: plan.data?.workouts ?? [],
        exercises,
        today,
        locale,
        recordedAt,
        newId,
      });
    const counted = (count: number, date: string | undefined, one: string, other: string) =>
      count === 1 ? format(one, { date: date ?? '' }) : format(other, { count, date: date ?? '' });
    const onSave = () => {
      if (!canSaveProgram(editing) || !plan.data) return;
      const saved = build(new Date().toISOString());
      const count = saved.placements.placed.length;
      const until = saved.placements.container
        ? formatShortDate(saved.placements.container.toDate, locale)
        : undefined;
      // AC11: a routine being replaced asks first, with what will be planned.
      if (current.data && confirm === null) {
        setConfirm(
          count === 0 ? p.replaceNone : counted(count, until, p.replaceOne, p.replaceOther),
        );
        return;
      }
      program.save(saved, locale);
      offerProgramUndo({
        message: count === 0 ? p.savedNone : counted(count, until, p.savedOne, p.savedOther),
        saved,
        locale,
      });
      close();
    };
    return (
      <ProgramAiPreview
        draft={editing}
        dispatch={(action) => {
          setConfirm(null);
          dispatchRoutineDraft(action);
        }}
        schedule={proposal.schedule}
        daysChosen={result.daysChosen}
        reasons={proposal.reasons}
        summary={result.summary}
        notices={result.notices}
        injury={result.injury}
        fallback={proposal.fallback}
        lines={
          <>
            {routineSafety(flags).showsPainLine ? (
              <AppText variant="caption" tone="muted" testID="routine-pain-line">
                {r.painLine}
              </AppText>
            ) : null}
            {flags.includes('high_training_load') ? (
              <SafetyNotices notices={['high_training_load']} />
            ) : null}
          </>
        }
        confirm={confirm}
        onAddExercise={(sessionId) =>
          router.push({ pathname: '/training/picker', params: { routine: sessionId } })
        }
        exerciseNote={exerciseNote}
        onSave={onSave}
        onCancelConfirm={() => setConfirm(null)}
        onBack={() => {
          setRoutineDraft(null);
          setConfirm(null);
          setPhase({ kind: 'form', notice: null });
        }}
      />
    );
  }

  if (!gym) {
    return (
      <Screen
        testID="program-ai-no-gym"
        footer={<Button variant="ghost" label={a.cancel} onPress={close} />}
      >
        <AppText variant="title">{a.title}</AppText>
        <AppText tone="muted">{a.noGym}</AppText>
        <Button
          variant="secondary"
          label={a.noGymLink}
          onPress={() => router.push('/settings/week')}
          testID="program-ai-no-gym-link"
        />
      </Screen>
    );
  }

  const stopped = screen?.outcome === 'stop';
  const submit = () => {
    const body = requestBody();
    if (!body || stopped) return;
    // The wizard's answers and the areas are stored as the wizard does (AC2, AC5), also offline.
    const areas = declaresInjury && answers ? (answers.bothering ? answers.areas : []) : null;
    if (
      userId &&
      (body.experience !== profile.trainingExperience ||
        body.equipment !== profile.equipmentAccess ||
        (areas !== null && areas.join() !== profile.injuryAreas.join()))
    ) {
      saveTrainingProfile.mutate({
        id: userId,
        update: {
          experience: body.experience,
          equipment: body.equipment,
          ...(areas === null ? {} : { injuryAreas: areas }),
        },
      });
    }
    if (!online) return setPhase({ kind: 'form', notice: a.offline });
    setPhase({ kind: 'ai', request: body, jobId: null, joined: false });
    // A promise, not `mutate`'s callbacks: those never run once the screen is left, and Today must
    // still learn about the job.
    memory.clear();
    startAi.mutateAsync({ ...body, clientRequestId: newId() }).then(
      (started) => {
        if (started.status === 'safety') return setPhase({ kind: 'safety', safety: started.kind });
        followProgramJob(started.job.id);
        // Only a job started with this preference; one already running is another's (spec 032 AC1).
        if (started.status !== 'job_running') memory.look('workout_program', body.preference);
        setPhase((now) =>
          now.kind === 'ai' && now.jobId === null
            ? { ...now, jobId: started.job.id, joined: started.status === 'job_running' }
            : now,
        );
      },
      (error: unknown) => {
        const failure = workoutProgramAiStartFailure(error);
        if (failure === 'programs_unavailable') {
          setRefused(true);
          void me.refetch();
          return;
        }
        if (failure === 'injury_screen_required') {
          return setPhase({ kind: 'form', notice: t.errors.injury_screen_required });
        }
        setPhase(fallbackPhase(body, workoutProgramAiFallback(failure)));
      },
    );
  };

  const status =
    catalog.isPending || entitlements.isPending ? (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={t.common.loading}
        testID="program-ai-loading"
      />
    ) : catalog.isError && !catalog.data ? (
      <Notice tone="danger" message={a.loadError} testID="program-ai-error">
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void catalog.refetch()}
          testID="program-ai-retry"
        />
      </Notice>
    ) : !online ? (
      <Notice tone="info" message={a.offline} testID="program-ai-offline" />
    ) : phase.notice ? (
      <Notice tone="info" message={phase.notice} testID="program-ai-notice" />
    ) : null;

  return (
    <ProgramAiForm
      values={values}
      onChange={setValues}
      focus={profile.trainingFocus ?? DEFAULT_TRAINING_FOCUS}
      gym={gym}
      injury={
        declaresInjury ? (
          <InjuryScreenFields
            draft={injury}
            onChange={setInjury}
            result={screen}
            onRemoveInjury={() => router.push('/settings/profile')}
          />
        ) : null
      }
      remaining={allowance?.remaining ?? 0}
      status={status}
      canSubmit={
        online && exercises.length > 0 && requestBody() !== null && !stopped && !startAi.isPending
      }
      onSubmit={submit}
      onCancel={close}
      onChangeWeek={() => router.push('/settings/week')}
      onChangeFocus={() => router.push('/settings/profile')}
      onStarter={() => router.replace('/training/routine/new')}
    />
  );
}
