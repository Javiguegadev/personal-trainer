import {
  isApiError,
  mealPlanAiFallback,
  mealPlanAiResultOf,
  mealPlanAiStartFailure,
  type MealPlanAiFallback,
} from '@pt/api-client';
import type {
  AiJob,
  MealPlan,
  MealPlanAiPreferenceRules,
  MealPlanAiResult,
  MealPlanRequest,
  MealType,
  VoiceSafetyKind,
} from '@pt/contracts';
import {
  acceptMealPlan,
  alternativesFor,
  applyAlternative,
  buildMealPlan,
  mealPlanAvailability,
  mealPlanDayChoices,
  mealPlanDays,
  mealPlanInputFrom,
  readMealPlanPreference,
  removeSlot,
  replanDay,
  withPreferenceRules,
  type MealPlanInput,
} from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { FixedReply } from '@/components/FixedReply';
import { MealPlanAiLines } from '@/components/MealPlanAiLines';
import { MealPlanAiWaiting } from '@/components/MealPlanAiWaiting';
import { MemorySuggestion } from '@/components/MemorySuggestion';
import { MealPlanForm, type MealPlanFormValues } from '@/components/MealPlanForm';
import { MealPlanPreview, type OpenAlternatives } from '@/components/MealPlanPreview';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { SupportReply } from '@/components/SupportReply';
import { useI18n } from '@/hooks/useI18n';
import { useMemorySuggestion } from '@/hooks/useMemorySuggestion';
import { useOnline } from '@/hooks/useOnline';
import { usePlanActions } from '@/hooks/usePlanActions';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useAiJob,
  useCancelAiJob,
  useEntitlements,
  useMarkAiJobSeen,
  useMe,
  useMealPlanSources,
  useStartMealPlanAi,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { followMealPlanJob, forgetMealPlanJob } from '@/lib/mealPlanJob';
import { queryClient } from '@/lib/query';
import { MENU_UNDO_MS } from '@/lib/planUndo';

/** A proposal on the device: the request, the plan and the seed each day was last built with. */
interface Proposal {
  request: MealPlanRequest;
  plan: MealPlan;
  seeds: Readonly<Record<string, number>>;
  /** The preference's hard rules (D33), applied to every change on the device; none without one. */
  rules: MealPlanAiPreferenceRules;
  /** The preference asked for less than the targets (D36). */
  restrictionAsked: boolean;
  /** The AI job the plan came from (its container's origin is `ai`); null: the free menu. */
  jobId: string | null;
  /** The AI's reason per day; a day changed on the device loses its own (D38). */
  reasons: Readonly<Record<string, string>>;
  /** Why the free menu is shown in place of the AI's (AC12). */
  fallback: MealPlanAiFallback | null;
  /** A finished job shown here, as the menu or as its fallback: marked seen (spec 028 AC4). */
  seenJobId: string | null;
}

/** The AI menu being asked: its job once the start answered (null until then). */
interface AiRun {
  kind: 'ai';
  /** Null for a job opened from Today (`?job=`): its menu, or a line when it has none. */
  request: MealPlanRequest | null;
  preference: string;
  jobId: string | null;
  /** The start found a menu already being prepared (409 `job_running`). */
  joined: boolean;
}

type Phase =
  | { kind: 'form'; notice: string | null }
  | AiRun
  | { kind: 'safety'; safety: VoiceSafetyKind }
  | { kind: 'proposal'; proposal: Proposal };

/** The first proposal of a request; "Otra propuesta" moves a day's seed on from it (AC6, AC7). */
const FIRST_SEED = 0;

const NO_RULES: MealPlanAiPreferenceRules = { allergies: [], dietType: null };

const withoutDay = (reasons: Readonly<Record<string, string>>, date: string) =>
  Object.fromEntries(Object.entries(reasons).filter(([day]) => day !== date));

/** The AI menu of a job's result (AC10, AC11): its reasons by day, its preference's rules. */
function aiProposal(jobId: string, result: MealPlanAiResult): Proposal {
  return {
    request: result.request,
    plan: result.plan,
    seeds: {},
    rules: result.preferenceRules,
    restrictionAsked: result.restrictionAsked,
    jobId,
    reasons: Object.fromEntries(result.reasons.map((reason) => [reason.localDate, reason.text])),
    fallback: null,
    seenJobId: jobId,
  };
}

/**
 * "Proponer menú" (spec 025): the form (AC4), then the proposed menu built on the device by `@pt/core`
 * from the cached dishes, targets and plan (AC5–AC7, AC9), and "Añadir al plan" as one plan write with
 * a 10-second undo (AC8). With `mealPlanMode` `ai` (part c) the form takes a preference, the AI job is
 * followed in steps, and its menu, or the free one with a line when it cannot be had (AC10–AC12), is
 * changed and accepted the same way. Never offered with `ed_soft_stop` or `pregnancy` (AC14, AC15).
 * `?week=` (a Monday) comes from the planner: next week's opens on "La semana que viene". `?job=` comes
 * from Today's card: that AI menu's wait or its menu.
 */
export default function MealPlanRoute() {
  const me = useMe();
  const today = useToday();
  const { week, job } = useLocalSearchParams<{ week?: string; job?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  const nextWeek = week !== undefined && week === mealPlanDayChoices(today).nextWeek[0];
  return <MealPlanScreen today={today} startNextWeek={nextWeek} openJobId={job ?? null} />;
}

function MealPlanScreen({
  today,
  startNextWeek,
  openJobId,
}: {
  today: string;
  startNextWeek: boolean;
  openJobId: string | null;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const me = useMe();
  const online = useOnline();
  const actions = usePlanActions();
  const entitlements = useEntitlements();
  const startAi = useStartMealPlanAi();
  const cancelJob = useCancelAiJob();
  const memory = useMemorySuggestion();
  const { mutate: markSeen } = useMarkAiJobSeen();
  const softStop = useSoftStop(me.data?.softStop ?? null);
  const f = t.mealPlan.form;
  const p = t.mealPlan.preview;
  const [values, setValues] = useState<MealPlanFormValues>(() => ({
    option: startNextWeek ? 'next_week' : 'rest_of_week',
    picked: [],
    mealsPerDay: 4,
    maxPrepMinutes: null,
    useOwnRecipes: false,
    preference: '',
  }));
  const [phase, setPhase] = useState<Phase>(() =>
    openJobId
      ? { kind: 'ai', request: null, preference: '', jobId: openJobId, joined: false }
      : { kind: 'form', notice: null },
  );
  const [changing, setChanging] = useState<OpenAlternatives | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The API refused the menu (`menus_unavailable`): `/me` is read again for the reason. */
  const [refused, setRefused] = useState(false);
  const [cancelError, setCancelError] = useState(false);
  const sources = useMealPlanSources(today, locale, { ownRecipes: values.useOwnRecipes });
  const job = useAiJob(phase.kind === 'ai' ? phase.jobId : null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const choices = mealPlanDayChoices(today);
  const days = mealPlanDays(values.option, values.picked, choices);
  const profile = me.data?.profile ?? null;
  const availability = mealPlanAvailability(
    profile?.safetyFlags ?? [],
    profile !== null && me.data?.targets !== null,
  );
  const allowance = entitlements.data?.features.meal_plan;
  const ai =
    entitlements.data?.mealPlanMode === 'ai' ? { remaining: allowance?.remaining ?? 0 } : null;

  /** The plan's input for a request and its rules, from what the device holds now; null: none. */
  const inputFor = (
    request: MealPlanRequest,
    rules: MealPlanAiPreferenceRules,
  ): MealPlanInput | null => {
    if (sources.status !== 'ready') return null;
    const start = mealPlanInputFrom(request, sources.sources);
    return start.ok ? withPreferenceRules(start.input, rules) : null;
  };

  /**
   * The free menu (part b), or in place of the AI's (AC12) with its line: the preference's rules
   * still apply (D33), so "sin gluten" holds whoever chose the dishes.
   */
  const freePhase = (
    request: MealPlanRequest,
    preference: string,
    fallback: MealPlanAiFallback | null,
    seenJobId: string | null = null,
  ): Phase => {
    const base = inputFor(request, NO_RULES);
    if (!base) return { kind: 'form', notice: f.loadError };
    const read = preference
      ? readMealPlanPreference(preference, base.prefs)
      : { rules: NO_RULES, restrictionAsked: false };
    const input = withPreferenceRules(base, read.rules);
    return {
      kind: 'proposal',
      proposal: {
        request,
        plan: buildMealPlan(input),
        seeds: {},
        rules: read.rules,
        restrictionAsked: read.restrictionAsked,
        jobId: null,
        reasons: {},
        fallback,
        seenJobId,
      },
    };
  };

  /** What a finished job leads to: its menu, the free one with a line, or the form (cancelled). */
  const afterJob = (run: AiRun, finished: AiJob): Phase => {
    if (finished.status === 'cancelled') return { kind: 'form', notice: null };
    const result = mealPlanAiResultOf(finished);
    if (result) return { kind: 'proposal', proposal: aiProposal(finished.id, result) };
    const failure = finished.status === 'failed' ? finished.failure : null;
    if (!run.request) return { kind: 'form', notice: t.mealPlan.ai.jobFailed };
    return freePhase(run.request, run.preference, mealPlanAiFallback(failure), finished.id);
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
  if (gone) setPhase({ kind: 'form', notice: t.mealPlan.ai.jobFailed });

  // A finished job shown here leaves the unseen list (spec 028 AC4): Today offers it no more.
  const seenJobId = phase.kind === 'proposal' ? phase.proposal.seenJobId : null;
  useEffect(() => {
    if (!seenJobId) return;
    markSeen(seenJobId);
    forgetMealPlanJob(seenJobId);
  }, [seenJobId, markSeen]);

  // A preference with a safety term (spec 021 D8): the assistant's fixed reply, before any check of
  // the flags it may just have raised.
  if (phase.kind === 'safety') {
    return (
      <Screen
        testID="meal-plan-safety"
        footer={
          <Button
            variant="ghost"
            label={t.mealPlan.ai.back}
            onPress={() => setPhase({ kind: 'form', notice: null })}
            testID="meal-plan-safety-back"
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

  // Opened by a link with a flag that offers no menus, or refused by the API: the planner's line
  // instead (AC14, AC15). Also checked before a job's menu is shown (D14).
  if (availability !== 'ok' || refused) {
    return (
      <Screen
        testID="meal-plan-unavailable"
        footer={<Button variant="ghost" label={f.cancel} onPress={close} />}
      >
        <Notice
          tone="info"
          message={
            availability === 'ed_soft_stop'
              ? t.mealPlan.edSoftStop
              : availability === 'pregnancy'
                ? t.mealPlan.pregnancy
                : availability === 'no_targets'
                  ? f.noTargets
                  : t.mealPlan.ai.unavailable
          }
        />
      </Screen>
    );
  }

  if (phase.kind === 'ai') {
    const { jobId, request, preference } = phase;
    return (
      <MealPlanAiWaiting
        step={job.data?.step ?? 'reading'}
        joined={phase.joined}
        offline={jobId !== null && (!online || job.isError)}
        onCancel={
          jobId === null
            ? null
            : () => {
                setCancelError(false);
                cancelJob.mutate(jobId, {
                  // The cancelled job is cached at once: the render above goes back to the form.
                  onSuccess: (cancelled) => {
                    markSeen(cancelled.id);
                    forgetMealPlanJob(cancelled.id);
                  },
                  onError: (error) => {
                    // It finished first: read it, and its menu is shown.
                    if (isApiError(error, 'job_finished')) void job.refetch();
                    else setCancelError(true);
                  },
                });
              }
        }
        onLeave={() => router.dismissTo('/')}
        cancelling={cancelJob.isPending}
        cancelError={cancelError}
        onWithoutAi={request ? () => setPhase(freePhase(request, preference, 'network')) : null}
      >
        <MemorySuggestion found={memory.found} />
      </MealPlanAiWaiting>
    );
  }

  if (phase.kind === 'proposal') {
    const { proposal } = phase;
    const input = inputFor(proposal.request, proposal.rules);
    const update = (plan: MealPlan, date: string, seeds = proposal.seeds) => {
      setChanging(null);
      setNotice(null);
      setPhase({
        kind: 'proposal',
        proposal: { ...proposal, plan, seeds, reasons: withoutDay(proposal.reasons, date) },
      });
    };
    const accept = () => {
      // The hard rules again, with the profile of the tap (D14) and the preference's (D33).
      const now = inputFor(proposal.request, proposal.rules);
      if (!now) return setNotice(f.loadError);
      const result = acceptMealPlan(
        proposal.plan,
        now,
        newId,
        new Date().toISOString(),
        proposal.jobId,
      );
      const count = result.items.length;
      if (count === 0) return setNotice(p.nothing);
      const added = count === 1 ? p.acceptedOne : format(p.acceptedOther, { count: String(count) });
      const skipped =
        result.skipped > 0 ? format(p.skipped, { count: String(result.skipped) }) : null;
      actions.saveWithUndo(
        result.changes,
        result.undo,
        skipped ? `${added}. ${skipped}` : added,
        MENU_UNDO_MS,
      );
      close();
    };
    return (
      <MealPlanPreview
        plan={proposal.plan}
        changing={changing}
        onChange={(date: string, mealType: MealType) =>
          input &&
          setChanging({
            date,
            mealType,
            alternatives: alternativesFor(proposal.plan, input, date, mealType),
          })
        }
        onPickAlternative={(alternative) =>
          update(applyAlternative(proposal.plan, alternative), alternative.day.localDate)
        }
        onCloseAlternatives={() => setChanging(null)}
        onRemove={(date, mealType) =>
          input && update(removeSlot(proposal.plan, input, date, mealType), date)
        }
        onAnother={(date) => {
          if (!input) return;
          const seed = (proposal.seeds[date] ?? proposal.request.seed) + 1;
          update(replanDay(proposal.plan, input, date, seed), date, {
            ...proposal.seeds,
            [date]: seed,
          });
        }}
        notice={notice}
        lines={
          <MealPlanAiLines
            fallback={proposal.fallback}
            fromAi={proposal.jobId !== null}
            rules={proposal.rules}
            restrictionAsked={proposal.restrictionAsked}
          />
        }
        reasons={proposal.reasons}
        onAccept={accept}
        onBack={() => {
          setChanging(null);
          setNotice(null);
          setPhase({ kind: 'form', notice: null });
        }}
      />
    );
  }

  const request: MealPlanRequest = {
    days,
    mealsPerDay: values.mealsPerDay,
    maxPrepMinutes: values.maxPrepMinutes,
    useOwnRecipes: values.useOwnRecipes,
    seed: FIRST_SEED,
  };

  const submit = () => {
    if (sources.status !== 'ready') return;
    if (!ai) return setPhase(freePhase(request, '', null));
    const preference = values.preference.trim();
    // Known before asking: the free menu with its line (AC12).
    if (ai.remaining === 0) return setPhase(freePhase(request, preference, 'cap'));
    if (!online) return setPhase(freePhase(request, preference, 'network'));
    setPhase({ kind: 'ai', request, preference, jobId: null, joined: false });
    // A promise, not `mutate`'s callbacks: those never run once the screen is left, and Today must
    // still learn about the job.
    memory.clear();
    startAi
      .mutateAsync({ ...request, preference, locale, localDate: today, clientRequestId: newId() })
      .then(
        (started) => {
          if (started.status === 'safety') {
            return setPhase({ kind: 'safety', safety: started.kind });
          }
          // Today follows it if the wait is left (D46).
          followMealPlanJob(started.job.id);
          // Only a job started with this preference; one already running is another's (spec 032 AC1).
          if (started.status !== 'job_running') memory.look('meal_plan', preference);
          setPhase((current) =>
            current.kind === 'ai' && current.jobId === null
              ? { ...current, jobId: started.job.id, joined: started.status === 'job_running' }
              : current,
          );
        },
        (error: unknown) => {
          const failure = mealPlanAiStartFailure(error);
          if (failure === 'menus_unavailable') {
            setRefused(true);
            void me.refetch();
            return;
          }
          setPhase(freePhase(request, preference, mealPlanAiFallback(failure)));
        },
      );
  };

  const status =
    sources.status === 'loading' ? (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={f.loading}
        testID="meal-plan-loading"
      />
    ) : sources.status === 'offline' ? (
      <Notice tone="info" message={f.offline} testID="meal-plan-offline" />
    ) : sources.status === 'error' ? (
      <Notice tone="danger" message={f.loadError} testID="meal-plan-error">
        <Button
          variant="secondary"
          label={t.common.retry}
          // The pieces that failed are among the screen's active queries.
          onPress={() => void queryClient.refetchQueries({ type: 'active' })}
          testID="meal-plan-retry"
        />
      </Notice>
    ) : phase.notice ? (
      <Notice tone="info" message={phase.notice} testID="meal-plan-form-notice" />
    ) : null;

  return (
    <MealPlanForm
      values={values}
      onChange={setValues}
      choices={choices}
      today={today}
      prefs={me.data?.dietaryPrefs ?? null}
      ai={ai}
      dayCount={days.length}
      status={status}
      canSubmit={sources.status === 'ready'}
      onSubmit={submit}
      onCancel={close}
    />
  );
}
