/**
 * The AI menu on the device (spec 025 part c). Starting it needs a connection: it is never paused,
 * queued or retried. The job is then followed with `useAiJob` (spec 028): a started or running job is
 * cached at once. When it cannot start or fails, the screen offers the free plan (AC12).
 */
import {
  MealPlanAiResultSchema,
  type AiJob,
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

/** A finished `meal_plan` job's result, or null (running, failed, or not a result of this kind). */
export function mealPlanAiResultOf(job: AiJob | undefined): MealPlanAiResult | null {
  if (!job || job.kind !== 'meal_plan' || job.status !== 'succeeded') return null;
  const parsed = MealPlanAiResultSchema.safeParse(job.result);
  return parsed.success ? parsed.data : null;
}
