import {
  ADAPTATION_RULES,
  TrainingAdaptationAiResultSchema,
  type AdaptationDecisionRequest,
  type AdaptationDecisionResponse,
  type AdaptationExplainRequest,
  type DeloadWeek,
  type Exercise,
  type Program,
  type TrainingAdaptation,
  type TrainingAdaptationAiOutput,
  type TrainingAdaptationAiResult,
  type TrainingAdaptationAiSlice,
  type SafetyFlag,
  type TrainingAdaptationResponse,
} from '@pt/contracts';
import {
  adaptationOffered,
  adaptationSlice,
  adaptationTextsFromAi,
  adaptationWeek,
  adaptationWindowStart,
  addDays,
  applyAdaptation,
  buildExerciseStats,
  clientToday,
  trainingAdaptation,
  undoAdaptation,
  withAiResult,
} from '@pt/core';
import type { AuthUser, Deps, StoredTrainingAdaptation } from '../deps';
import { AiJobInvalidOutput, getAiJob, startAiJob, type StartAiJobResult } from './ai-jobs';
import { planOf, premiumCap } from './entitlements';
import { memoryNotes } from './memory';
import { loggableExercises, type ExerciseCatalog } from './training';

/**
 * Adaptive training (spec 031): the proposal of the last complete week, computed by `@pt/core` on its
 * first read and stored; one `training_adaptation` job a week that explains it (spec 028); and the
 * user's decision, which writes the routine in the same transaction.
 */
type AdaptationDeps = Pick<
  Deps,
  | 'store'
  | 'now'
  | 'premiumAiAccess'
  | 'aiDailyBudgetUsd'
  | 'monitor'
  | 'background'
  | 'explainTrainingAdaptation'
>;

export type AdaptationRefusal = 'not_entitled' | 'programs_unavailable';
export type AdaptationExplainStart =
  | StartAiJobResult
  | { status: 'programs_unavailable' }
  /** 404: no open proposal with changes in that week. */
  | { status: 'not_found' };
export type AdaptationDecisionOutcome =
  AdaptationDecisionResponse | AdaptationRefusal | 'not_found' | 'decided' | 'stale';

/** Proposals read back: enough for the last lighter weeks and the latest decision. */
const HISTORY = 12;

const view = ({ deload: _, before: __, ...adaptation }: StoredTrainingAdaptation) => adaptation;

/** The lighter week in course on `today`, or null. */
const currentDeload = (
  stored: readonly StoredTrainingAdaptation[],
  today: string,
): DeloadWeek | null => stored.find((a) => a.deload && a.deload.to >= today)?.deload ?? null;

/** The job's result from the model's answer (AC7, AC8); throws when it breaks the contract. */
export function trainingAdaptationAiResult(
  output: TrainingAdaptationAiOutput,
  input: {
    adaptation: Pick<TrainingAdaptation, 'weekStart' | 'changes'>;
    slice: TrainingAdaptationAiSlice;
    catalog: readonly Exercise[];
    flags: readonly SafetyFlag[];
  },
): TrainingAdaptationAiResult {
  const parsed = TrainingAdaptationAiResultSchema.safeParse(adaptationTextsFromAi(output, input));
  if (!parsed.success) throw new AiJobInvalidOutput();
  return parsed.data;
}

export function createTrainingAdaptation(
  deps: AdaptationDeps,
  sources: { getExerciseCatalog: () => Promise<ExerciseCatalog> },
) {
  const { store } = deps;

  /** The plan first (spec 028 AC9), then the profile (AC15). */
  async function allowed(user: AuthUser) {
    const plan = await planOf(deps, user);
    if ((await premiumCap(deps, user.userId, plan, 'training_adaptation')).cap === 0) {
      return 'not_entitled' as const;
    }
    const { profile } = await store.getMe(user.userId);
    if (!profile || !adaptationOffered(profile.safetyFlags)) return 'programs_unavailable' as const;
    return profile;
  }

  /** A linked professional with the training scope manages the routine (AC6). */
  const managed = async (userId: string) =>
    (await store.listClientLinks(userId)).some(
      ({ link }) => link.status === 'active' && link.scopes.includes('training'),
    );

  const list = (userId: string) => store.listTrainingAdaptations(userId, HISTORY);

  /** Later than the stored routine, also when a device's clock runs ahead of the server's. */
  const writeTime = (program: Program) =>
    new Date(Math.max(deps.now().getTime(), Date.parse(program.recordedAt) + 1)).toISOString();

  async function respond(
    userId: string,
    weekStart: string,
    today: string,
  ): Promise<AdaptationDecisionResponse> {
    const [stored, program] = await Promise.all([list(userId), store.getProgram(userId)]);
    return {
      adaptation: view(stored.find((a) => a.weekStart === weekStart)!),
      program,
      deload: currentDeload(stored, today),
    };
  }

  return {
    /** `GET /me/training-adaptation` (AC1–AC6). */
    async get(
      user: AuthUser,
      today: string,
    ): Promise<TrainingAdaptationResponse | AdaptationRefusal> {
      const profile = await allowed(user);
      if (typeof profile === 'string') return profile;
      const { userId } = user;
      const [isManaged, stored, program] = await Promise.all([
        managed(userId),
        list(userId),
        store.getProgram(userId),
      ]);
      const deload = currentDeload(stored, today);
      if (isManaged) return { adaptation: null, deload, managedByProfessional: true };
      const base = { deload, managedByProfessional: false };
      const weekStart = adaptationWeek(today);
      const known = stored.find((a) => a.weekStart === weekStart);
      if (known) return { ...base, adaptation: view(known) };
      if (!program) return { ...base, adaptation: null };

      const sunday = addDays(weekStart, 6);
      const plannedFrom = addDays(weekStart, -7 * (ADAPTATION_RULES.fewSessionsWeeks - 1));
      const [workouts, checkins, plan, catalog, custom] = await Promise.all([
        store.listWorkouts(userId, adaptationWindowStart(weekStart), today),
        store.listCheckins(userId, weekStart, sunday),
        store.listPlan(userId, plannedFrom, sunday),
        sources.getExerciseCatalog(),
        store.listCustomExercises(userId),
      ]);
      const draft = trainingAdaptation({
        weekStart,
        today,
        profile,
        program,
        workouts,
        checkins,
        catalog: [...catalog.exercises, ...custom],
        plannedSessions: plan.workouts.filter((w) => w.kind === 'gym').length,
        deloads: stored.flatMap((a) => a.deload ?? []),
        previous: stored.find((a) => a.weekStart < weekStart) ?? null,
        locale: profile.locale,
      });
      if (!draft) return { ...base, adaptation: null };
      const saved = await store.insertTrainingAdaptation(userId, draft, deps.now());
      return { ...base, adaptation: view(saved) };
    },

    /** `POST /me/training-adaptation/{weekStart}/explain` (AC7): one job a week, whatever its end. */
    async explain(
      user: AuthUser,
      weekStart: string,
      request: AdaptationExplainRequest,
    ): Promise<AdaptationExplainStart> {
      const profile = await allowed(user);
      if (typeof profile === 'string') return { status: profile };
      const { userId } = user;
      const [stored, isManaged] = await Promise.all([list(userId), managed(userId)]);
      const adaptation = stored.find((a) => a.weekStart === weekStart);
      if (!adaptation || isManaged) return { status: 'not_found' };
      const earlier = adaptation.aiJobId && (await getAiJob(deps, userId, adaptation.aiJobId));
      if (earlier) return { status: 'started', job: earlier };
      if (adaptation.status !== 'proposed') return { status: 'not_found' };

      const [catalog, memories] = await Promise.all([
        sources.getExerciseCatalog(),
        memoryNotes(deps, userId),
      ]);
      const flags = profile.safetyFlags;
      const slice = adaptationSlice({
        profile,
        adaptation,
        catalog: catalog.exercises,
        memories,
        locale: request.locale,
        today: clientToday(deps.now(), profile.week.dayStartMinute),
      });
      const started = await startAiJob(
        deps,
        user,
        'training_adaptation',
        {
          clientRequestId: request.clientRequestId,
          input: { weekStart, locale: request.locale },
          snapshot: slice,
        },
        async (context) => {
          await context.setStep('choosing');
          const { output, usage } = await deps.explainTrainingAdaptation({
            slice,
            signal: context.signal,
          });
          await context.recordCall(usage);
          await context.setStep('checking');
          const result = trainingAdaptationAiResult(output, {
            adaptation,
            slice,
            catalog: catalog.exercises,
            flags,
          });
          // A cancelled job changes nothing (AC9); the proposal keeps the texts past the job's 30 days.
          if ((await store.getAiJob(userId, context.jobId))?.status === 'running') {
            const { texts, changes } = withAiResult(adaptation, result);
            await store.setAdaptationTexts(userId, weekStart, { texts, changes });
          }
          return result;
        },
      );
      if (started.status === 'started') {
        await store.setAdaptationJob(userId, weekStart, started.job.id);
      }
      return started;
    },

    /** `POST /me/training-adaptation/{weekStart}/decision` (AC10, AC14). */
    async decide(
      user: AuthUser,
      weekStart: string,
      request: AdaptationDecisionRequest,
    ): Promise<AdaptationDecisionOutcome> {
      const profile = await allowed(user);
      if (typeof profile === 'string') return profile;
      const { userId } = user;
      const adaptation = (await list(userId)).find((a) => a.weekStart === weekStart);
      if (!adaptation) return 'not_found';
      if (adaptation.status !== 'proposed') return 'decided';

      let decision: Parameters<typeof store.decideTrainingAdaptation>[3] = {
        status: 'rejected',
        appliedIds: [],
        before: null,
        deload: null,
        program: null,
      };
      if (request.decision === 'accept') {
        const [program, isManaged] = await Promise.all([store.getProgram(userId), managed(userId)]);
        if (!program || isManaged) return 'stale';
        const swaps = adaptation.changes.flatMap((c) =>
          c.kind === 'swap' && c.to ? [c.to.exerciseId] : [],
        );
        const [exercises, rows, catalog] = await Promise.all([
          loggableExercises(store, userId, swaps),
          store.listExerciseSetRows(userId),
          sources.getExerciseCatalog(),
        ]);
        const applied = applyAdaptation({
          program,
          changes: adaptation.changes,
          changeIds: request.changeIds,
          exercises,
          facts: {
            createdAt: adaptation.createdAt,
            profile,
            catalog: catalog.exercises,
            stats: new Map(buildExerciseStats(rows).map((s) => [s.exerciseId, s])),
          },
          now: deps.now().toISOString(),
          today: request.today,
          locale: request.locale,
        });
        if (!applied.ok) return 'stale';
        const appliedAt = writeTime(program);
        decision = {
          status: 'accepted',
          appliedIds: request.changeIds,
          before: { sessions: program.sessions, appliedAt },
          deload: applied.deload,
          program: {
            next: { ...applied.program, recordedAt: appliedAt },
            expectedRecordedAt: program.recordedAt,
          },
        };
      }
      const result = await store.decideTrainingAdaptation(userId, weekStart, deps.now(), decision);
      return result === 'ok' ? respond(userId, weekStart, request.today) : result;
    },

    /** `DELETE /me/training-adaptation/{weekStart}/decision`, "Deshacer" (AC13). */
    async undo(user: AuthUser, weekStart: string): Promise<AdaptationDecisionOutcome> {
      const profile = await allowed(user);
      if (typeof profile === 'string') return profile;
      const { userId } = user;
      const adaptation = (await list(userId)).find((a) => a.weekStart === weekStart);
      if (!adaptation) return 'not_found';
      let write: Parameters<typeof store.reopenTrainingAdaptation>[2] = null;
      if (adaptation.before) {
        const program = await store.getProgram(userId);
        const back = program && undoAdaptation(program, adaptation.before, writeTime(program));
        if (!back) return 'stale';
        write = { next: back, expectedRecordedAt: program.recordedAt };
      }
      const result = await store.reopenTrainingAdaptation(userId, weekStart, write);
      if (result !== 'ok') return result;
      return respond(userId, weekStart, clientToday(deps.now(), profile.week.dayStartMinute));
    },
  };
}
