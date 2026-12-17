/**
 * Entitlements and AI jobs (spec 028, ADR 009). The entitlements are cached offline (the persister
 * keeps every query) and refreshed on app open and after a refusal of a capped route (AC10). A job is
 * polled every `AI_JOB_LIMITS.pollMs` while it runs (AC3); the unseen list tells the app which jobs
 * finished while it was closed or on another screen (AC4).
 */
import { AI_JOB_LIMITS, type AiJob } from '@pt/contracts';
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
