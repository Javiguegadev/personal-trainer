/**
 * The weekly training proposal on the device (spec 031): one cached response for Today, the Training
 * tab, the proposal screen and the live session, kept offline with the lighter week (AC16). The
 * explanation is an AI job (spec 028), followed with `useAiJob`. The decision and its undo need a
 * connection: never paused, queued or retried, and they put the routine they answer in the cache.
 */
import type {
  AdaptationDecisionRequest,
  AdaptationDecisionResponse,
  AdaptationExplainRequest,
  Program,
  TrainingAdaptationResponse,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { entitlementsKeys, setAiJob } from './ai-jobs';
import { isApiError, type AdaptationExplainResult, type ApiClient } from './client';
import { trainingKeys } from './training';
import { isRejected } from './weights';

export const adaptationKeys = {
  /** `GET /me/training-adaptation`: the last one received, whatever the day. */
  current: ['training-adaptation'] as const,
  /** The week whose card the user closed ("Entendido"), kept on the device. */
  dismissed: ['training-adaptation-dismissed'] as const,
  /** The mutation that starts the explanation. */
  explain: ['training-adaptation', 'explain'] as const,
};

export function trainingAdaptationQueryOptions(api: ApiClient, today: string) {
  return queryOptions({
    queryKey: adaptationKeys.current,
    queryFn: () => api.getTrainingAdaptation({ today }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

/** Never paused and replayed later, never retried: the screen says "Necesita conexión". */
const online = { networkMode: 'always', retry: false } as const;

export interface ExplainAdaptationVariables extends AdaptationExplainRequest {
  weekStart: string;
}

/** Starts the week's explanation, or finds the one started before (AC7). */
export function explainAdaptationMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationKey: adaptationKeys.explain,
    mutationFn: ({ weekStart, ...body }: ExplainAdaptationVariables) =>
      api.explainTrainingAdaptation(weekStart, body),
    onSuccess: async ({ job }: AdaptationExplainResult) => {
      setAiJob(queryClient, job);
      await queryClient.invalidateQueries({ queryKey: entitlementsKeys.entitlements });
    },
  };
}

/** After a decision or its undo: the proposal, the lighter week and the routine as they are now. */
export function afterAdaptationDecision(
  queryClient: QueryClient,
  response: AdaptationDecisionResponse,
): void {
  queryClient.setQueryData<TrainingAdaptationResponse>(adaptationKeys.current, (cached) => ({
    managedByProfessional: cached?.managedByProfessional ?? false,
    adaptation: response.adaptation,
    deload: response.deload,
  }));
  queryClient.setQueryData<Program | null>(trainingKeys.program, response.program);
}

/**
 * After a 409 (`adaptation_decided` on another device, `adaptation_stale` after a newer week or a
 * routine that changed): both are fetched again, so the screen shows what the server holds.
 */
async function afterAdaptationConflict(queryClient: QueryClient, error: unknown): Promise<void> {
  if (!isApiError(error) || error.status !== 409) return;
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: adaptationKeys.current, exact: true }),
    queryClient.invalidateQueries({ queryKey: trainingKeys.program }),
    queryClient.invalidateQueries({ queryKey: trainingKeys.stats }),
  ]);
}

export type DecideAdaptationVariables = AdaptationDecisionRequest & { weekStart: string };

/** An answer on its way with the state before the decision must not overwrite it. */
const cancelReads = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.cancelQueries({ queryKey: adaptationKeys.current, exact: true }),
    queryClient.cancelQueries({ queryKey: trainingKeys.program }),
  ]);

/** "Aplicar N cambios" or "Ahora no" (AC10). */
export function decideAdaptationMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ weekStart, ...body }: DecideAdaptationVariables) =>
      api.decideTrainingAdaptation(weekStart, body),
    onMutate: () => cancelReads(queryClient),
    onSuccess: (response: AdaptationDecisionResponse) =>
      afterAdaptationDecision(queryClient, response),
    onError: (error: unknown) => afterAdaptationConflict(queryClient, error),
  };
}

/** "Deshacer" (AC13). */
export function undoAdaptationMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (weekStart: string) => api.undoTrainingAdaptation(weekStart),
    onMutate: () => cancelReads(queryClient),
    onSuccess: (response: AdaptationDecisionResponse) =>
      afterAdaptationDecision(queryClient, response),
    onError: (error: unknown) => afterAdaptationConflict(queryClient, error),
  };
}

/** "Entendido", or closing the card (AC1, AC3): that week's card stays closed on this device. */
export function dismissAdaptation(queryClient: QueryClient, weekStart: string): void {
  queryClient.setQueryData<string | null>(adaptationKeys.dismissed, weekStart);
}
