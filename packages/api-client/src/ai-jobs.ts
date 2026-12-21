/**
 * Entitlements and AI jobs (spec 028, ADR 009). The entitlements are cached offline (the persister
 * keeps every query) and refreshed on app open and after a refusal of a capped route (AC10). A job is
 * polled every `AI_JOB_LIMITS.pollMs` while it runs (AC3); the unseen list tells the app which jobs
 * finished while it was closed or on another screen (AC4).
 */
import { AI_JOB_LIMITS, type AiJob, type AiJobKind } from '@pt/contracts';
import { queryOptions, skipToken, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';

/** As `shouldRetry` of the hooks: never a refusal (4xx), twice a transient error. */
const shouldRetryRequest = (failureCount: number, error: unknown) =>
  !(isApiError(error) && error.status < 500) && failureCount < 2;

export const entitlementsKeys = {
  entitlements: ['entitlements'] as const,
};

export const aiJobKeys = {
  /** Prefix of every job query. */
  all: ['ai-jobs'] as const,
  job: (id: string) => ['ai-jobs', 'job', id] as const,
  unseen: ['ai-jobs', 'unseen'] as const,
};

export function entitlementsQueryOptions(api: ApiClient) {
  return queryOptions({
    queryKey: entitlementsKeys.entitlements,
    queryFn: () => api.getEntitlements(),
    retry: shouldRetryRequest,
  });
}

/** A 403 or 429 of a capped route: what is left today changed (AC10). */
export function afterCapRefusal(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: entitlementsKeys.entitlements });
}

/** Every `pollMs` while the job runs; never once it finished (AC3). */
export function aiJobPollInterval(job: AiJob | undefined): number | false {
  return job?.status === 'running' ? AI_JOB_LIMITS.pollMs : false;
}

/** Pass `null` until there is a job to follow. */
export function aiJobQueryOptions(api: ApiClient, id: string | null) {
  return queryOptions({
    queryKey: aiJobKeys.job(id ?? ''),
    queryFn: id ? async () => (await api.getAiJob(id)).job : skipToken,
    retry: shouldRetryRequest,
    refetchInterval: (query) => aiJobPollInterval(query.state.data),
    // Not while the app is in the background: the unseen list tells it what finished meanwhile (AC4).
    refetchIntervalInBackground: false,
  });
}

export function unseenAiJobsQueryOptions(api: ApiClient) {
  return queryOptions({
    queryKey: aiJobKeys.unseen,
    queryFn: async () => (await api.listUnseenAiJobs()).jobs,
    retry: shouldRetryRequest,
  });
}

/** A job the API answered (a cancel, a start): it is the job's cached state at once. */
export function setAiJob(queryClient: QueryClient, job: AiJob): void {
  queryClient.setQueryData(aiJobKeys.job(job.id), job);
}

/** A job marked seen leaves the unseen list at once. */
export function withoutSeenJob(queryClient: QueryClient, id: string): void {
  queryClient.setQueryData<AiJob[]>(aiJobKeys.unseen, (jobs) => jobs?.filter((j) => j.id !== id));
}

/**
 * The AI job of a kind Today tells about (spec 025 part c, spec 030 AC8): the one this device asked for
 * while it is still being prepared, or the newest finished one not seen yet, ready (with a valid
 * result) or failed. A cancelled job is never told about.
 */
export type AiJobCard<R> =
  | { kind: 'running'; job: AiJob }
  | { kind: 'ready'; job: AiJob; result: R }
  | { kind: 'failed'; job: AiJob };

export function aiJobCard<R>(
  kind: AiJobKind,
  /** The finished job's result, or null when it has no valid one. */
  resultOf: (job: AiJob) => R | null,
  /** `GET /me/ai-jobs?unseen=true`. */
  unseen: readonly AiJob[] | undefined,
  /** The job this device asked for and has not shown yet, as last read. */
  followed: AiJob | undefined,
): AiJobCard<R> | null {
  if (followed?.kind === kind && followed.status === 'running') {
    return { kind: 'running', job: followed };
  }
  const jobs = new Map<string, AiJob>();
  for (const job of unseen ?? []) jobs.set(job.id, job);
  // The followed job as last read is fresher than the list.
  if (followed) jobs.set(followed.id, followed);
  const newest = [...jobs.values()]
    .filter(
      (job) =>
        job.kind === kind &&
        job.seenAt === null &&
        (job.status === 'succeeded' || job.status === 'failed'),
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!newest) return null;
  const result = resultOf(newest);
  return result ? { kind: 'ready', job: newest, result } : { kind: 'failed', job: newest };
}
