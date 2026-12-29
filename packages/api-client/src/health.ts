/**
 * The health import (spec 027): the device reads Apple Health or Health Connect, summarises the
 * samples and sends them in one write. That write waits in the offline queue like any other (AC4) and
 * is registered by key, so one queued before a restart is still sent. Held weights and what a sync
 * brought live on the device (D4): they reach the app through `HealthImportEvents`.
 */
import type {
  HealthImportedDeleteResponse,
  HealthImportRequest,
  HealthImportResponse,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { checkinKeys, checkinRange } from './checkins';
import { isApiError, type ApiClient } from './client';
import { healthMetricsKey, meKey, reviewKey, strengthKey, waterKey } from './keys';
import { trainingKeys } from './training';
import { invalidateWeekLogs } from './week';
import { isRejected, weightKeys } from './weights';

export const healthKeys = {
  /** The nights, heart values and workout metrics (spec 040), 12 weeks back as the check-ins. */
  metrics: healthMetricsKey,
  /** The last import the API refused, until the user dismisses it. */
  rejected: ['health-rejected'] as const,
  /** Prefix of both mutations. */
  mutations: ['health'] as const,
  import: ['health', 'import'] as const,
  deleteImported: ['health', 'delete-imported'] as const,
};

/** The body of `POST /me/health/import`, built by the device's sync. */
export type HealthImportVariables = HealthImportRequest;

export interface DeleteImportedVariables {
  today: string;
}

/** An import the API refused (4xx): it is not sent again. */
export interface RejectedHealthImport {
  /** The device time of the sync. */
  recordedAt: string;
  /** `errors.<code>` in i18n. */
  code: string;
  fields: Readonly<Record<string, string>>;
}

/**
 * What the app hears of an import once it reached the API, also one queued offline and sent after a
 * restart, before any screen mounts: the held weights (AC11, D4) and the counts of "Salud conectada"
 * (AC5); or its refusal, after which the device reads the 28 days again (its anchors moved past the
 * samples it sent).
 */
export interface HealthImportEvents {
  imported?: (response: HealthImportResponse, request: HealthImportRequest) => void;
  rejected?: (rejection: RejectedHealthImport, request: HealthImportRequest) => void;
}

/** `GET /me/health/metrics` for the days the check-in list holds (spec 040). */
export function healthMetricsQueryOptions(api: ApiClient, today: string) {
  return queryOptions({
    queryKey: healthKeys.metrics,
    queryFn: () => api.getHealthMetrics(checkinRange(today)),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

/** Which cached lists an import changed: a sync that wrote nothing refetches nothing (AC4). */
export function healthImportChanges(response: HealthImportResponse): {
  sleep: boolean;
  weights: boolean;
  workouts: boolean;
  metrics: boolean;
} {
  return {
    sleep: response.sleep.written.length > 0,
    weights: response.weights.written.length > 0,
    workouts: response.workouts.written.length + response.workouts.deleted.length > 0,
    metrics: response.metrics.days.length + response.metrics.workouts.length > 0,
  };
}

const EVERYTHING = { sleep: true, weights: true, workouts: true, metrics: true };

/** Refetches what imported rows show in: the check-in, the weight log, the training log and the days. */
async function refetchImported(
  queryClient: QueryClient,
  changed: ReturnType<typeof healthImportChanges>,
): Promise<void> {
  const keys: (readonly unknown[])[] = [];
  // Only their own screens show them: no other list reads the heart values (ADR 010).
  if (changed.metrics) await queryClient.invalidateQueries({ queryKey: healthKeys.metrics });
  if (changed.sleep) keys.push(checkinKeys.list);
  // The profile weight and the targets follow the latest weight (AC12), and the strength ratios
  // read the body weight (spec 024).
  if (changed.weights) keys.push(weightKeys.list, meKey, strengthKey);
  // An imported session raises the day's water target (spec 023 AC2).
  if (changed.workouts) keys.push(trainingKeys.log, waterKey);
  if (keys.length === 0) return;
  await Promise.all([
    ...keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    // The week view and the day screens show the three (AC9, AC12, AC15).
    invalidateWeekLogs(queryClient),
    // The weekly review reads the week's weights, sleep and sessions (spec 014).
    queryClient.invalidateQueries({ queryKey: reviewKey }),
  ]);
}

/**
 * Registers the import on the query client. Call it once, before any persisted mutation is resumed: a
 * mutation restored from storage finds its function through its key.
 */
export function registerHealthMutations(
  queryClient: QueryClient,
  api: ApiClient,
  events: HealthImportEvents = {},
): void {
  queryClient.setMutationDefaults(healthKeys.import, {
    // One write at a time, in the order the syncs read them; "Borrar los datos importados" waits
    // behind them (same scope).
    scope: { id: 'health' },
    retry: (_failureCount: number, error: unknown) => !isRejected(error),
    retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
    mutationFn: (request: HealthImportVariables) => api.importHealth(request),
    onMutate: () => {
      queryClient.setQueryData(healthKeys.rejected, null);
    },
    onError: (error: unknown, request: HealthImportVariables) => {
      // Only a refusal gets here (the rest is retried).
      const rejection: RejectedHealthImport = {
        recordedAt: request.recordedAt,
        code: isApiError(error) ? error.code : 'internal_error',
        fields: isApiError(error) ? error.fields : {},
      };
      queryClient.setQueryData(healthKeys.rejected, rejection);
      events.rejected?.(rejection, request);
    },
    onSuccess: async (response: HealthImportResponse, request: HealthImportVariables) => {
      // An imported weight that moved the targets shows the notice of a typed one (AC12).
      if (response.targetsChange)
        queryClient.setQueryData(weightKeys.targetsChange, response.targetsChange);
      events.imported?.(response, request);
      const changes = healthImportChanges(response);
      // A workout the store deleted takes its values with it, also from a session that stays (AC14).
      const metrics = changes.metrics || request.deletedWorkoutIds.length > 0;
      await refetchImported(queryClient, { ...changes, metrics });
    },
  });
}

/**
 * "Borrar los datos importados" (AC6), after the screen's confirmation. Needs a connection: never
 * paused and replayed later, never retried; the screen disables it offline. It runs after the imports
 * already sent (same scope), so none of them brings the data back.
 */
export function deleteImportedMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    mutationKey: healthKeys.deleteImported,
    scope: { id: 'health' },
    networkMode: 'always',
    retry: false,
    mutationFn: ({ today }: DeleteImportedVariables) => api.deleteImportedHealth({ today }),
    onSuccess: async (response: HealthImportedDeleteResponse) => {
      // The profile weight follows the weight log as after a deleted weight (spec 003 AC9).
      if (response.targetsChange)
        queryClient.setQueryData(weightKeys.targetsChange, response.targetsChange);
      await refetchImported(queryClient, EVERYTHING);
    },
  } as const;
}

/** Removes the notice of a refused import once the user has seen it. */
export function dismissHealthRejection(queryClient: QueryClient): void {
  queryClient.setQueryData(healthKeys.rejected, null);
}
