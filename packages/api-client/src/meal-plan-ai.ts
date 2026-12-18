/**
 * The AI menu on the device (spec 025 part c). Starting it needs a connection: it is never paused,
 * queued or retried. The job is then followed with `useAiJob` (spec 028): a started or running job is
 * cached at once. When it cannot start or fails, the screen offers the free plan (AC12).
 */
import {
  MealPlanAiResultSchema,
  type AiJob,
  type AiJobFailure,
  type MealPlanAiRequest,
  type MealPlanAiResult,
} from '@pt/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { setAiJob, entitlementsKeys } from './ai-jobs';
import { isApiError, type ApiClient, type MealPlanAiStartResult } from './client';
import { meKey, reviewKey } from './keys';

export const mealPlanAiKeys = {
  /** The mutation of one start. */
  start: ['meal-plan-ai', 'start'] as const,
};

/**
 * Why the AI menu did not start (AC12): the plan has no AI menus, the profile gets no menus (AC14,
 * AC15), the day's AI menus are used up, no connection (a time-out too), anything else.
 */
export type MealPlanAiStartFailure =
  'not_entitled' | 'menus_unavailable' | 'ai_cap_reached' | 'network' | 'other';

export function mealPlanAiStartFailure(error: unknown): MealPlanAiStartFailure {
  if (isApiError(error, 'not_entitled')) return 'not_entitled';
  if (isApiError(error, 'menus_unavailable')) return 'menus_unavailable';
  if (isApiError(error, 'ai_cap_reached')) return 'ai_cap_reached';
  if (error instanceof TypeError || (error instanceof Error && error.name === 'ApiTimeoutError')) {
    return 'network';
  }
  return 'other';
}

/**
 * Why the free plan is shown in place of the AI menu (AC12), for its line: the day's AI menus used up,
 * the AI unavailable now (the global budget, the model), no connection, a plan without AI menus, or
 * any other failure (an invalid answer, a time-out).
 */
export type MealPlanAiFallback = 'cap' | 'unavailable' | 'network' | 'not_entitled' | 'failed';

/** The fallback of a start that failed or a job that failed (`menus_unavailable` offers no plan). */
export function mealPlanAiFallback(
  failure: Exclude<MealPlanAiStartFailure, 'menus_unavailable'> | AiJobFailure | null,
): MealPlanAiFallback {
  switch (failure) {
    case 'ai_cap_reached':
      return 'cap';
    case 'budget':
    case 'ai_unavailable':
      return 'unavailable';
    case 'network':
      return 'network';
    case 'not_entitled':
      return 'not_entitled';
    default:
      return 'failed';
  }
}

/**
 * One start. A job (started now, by an earlier try, or already running) is cached for `useAiJob`, and
 * what is left today is read again (spec 028 AC10). A safety reply that raised a flag fetches `/me`
 * and the review again, as the assistant does: the screens then hide the numbers.
 */
export function mealPlanAiStartMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    mutationKey: mealPlanAiKeys.start,
    networkMode: 'always' as const,
    retry: false,
    mutationFn: (request: MealPlanAiRequest) => api.startMealPlanAi(request),
    onSuccess: async (result: MealPlanAiStartResult) => {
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

/**
 * The AI menu Today tells about (spec 025 part c): the one this device asked for while it is still
 * being prepared, or the newest finished one not seen yet, ready (with a valid result) or failed. A
 * cancelled job is never told about.
 */
export type MealPlanJobCard =
  | { kind: 'running'; job: AiJob }
  | { kind: 'ready'; job: AiJob; result: MealPlanAiResult }
  | { kind: 'failed'; job: AiJob };

export function mealPlanJobCard(
  /** `GET /me/ai-jobs?unseen=true`. */
  unseen: readonly AiJob[] | undefined,
  /** The job this device asked for and has not shown yet, as last read. */
  followed: AiJob | undefined,
): MealPlanJobCard | null {
  if (followed?.kind === 'meal_plan' && followed.status === 'running') {
    return { kind: 'running', job: followed };
  }
  const jobs = new Map<string, AiJob>();
  for (const job of unseen ?? []) jobs.set(job.id, job);
  // The followed job as last read is fresher than the list.
  if (followed) jobs.set(followed.id, followed);
  const newest = [...jobs.values()]
    .filter(
      (job) =>
        job.kind === 'meal_plan' &&
        job.seenAt === null &&
        (job.status === 'succeeded' || job.status === 'failed'),
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!newest) return null;
  const result = mealPlanAiResultOf(newest);
  return result ? { kind: 'ready', job: newest, result } : { kind: 'failed', job: newest };
}

/** A finished `meal_plan` job's result, or null (running, failed, or not a result of this kind). */
export function mealPlanAiResultOf(job: AiJob | undefined): MealPlanAiResult | null {
  if (!job || job.kind !== 'meal_plan' || job.status !== 'succeeded') return null;
  const parsed = MealPlanAiResultSchema.safeParse(job.result);
  return parsed.success ? parsed.data : null;
}
