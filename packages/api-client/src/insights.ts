/**
 * The weekly insights on the device (spec 035): one cached response for the review screen and Today's card,
 * kept offline (AC15). Its key hangs from the review's, so whatever refetches the review (a new safety
 * signal above all, AC12) refetches it too. The AI's text needs a connection: never paused, queued or retried.
 */
import type {
  InsightTextsRequest,
  Locale,
  WeeklyInsights,
  WeeklyInsightsResponse,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { entitlementsKeys } from './ai-jobs';
import type { ApiClient } from './client';
import { reviewKey } from './keys';
import { isRejected } from './weights';

export const insightKeys = {
  /** `GET /me/insights`: the last one received, whatever the day. */
  current: [...reviewKey, 'insights'] as const,
};

export function insightsQueryOptions(api: ApiClient, today: string) {
  return queryOptions({
    queryKey: insightKeys.current,
    queryFn: () => api.getInsights({ today }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

/** Whether to ask for the AI's text: none is stored in the app's language, and a call may be made (AC7, AC10). */
export const needsInsightTexts = (
  response: WeeklyInsightsResponse | undefined,
  locale: Locale,
): boolean =>
  Boolean(
    response?.textsAvailable &&
    response.insights &&
    response.insights.patterns.length > 0 &&
    response.insights.texts?.locale !== locale,
  );

export interface InsightTextsVariables extends InsightTextsRequest {
  weekStart: string;
}

/** The week's AI text (AC7). An error changes nothing: the fixed wording stays (AC8). */
export function insightTextsMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    networkMode: 'always',
    retry: false,
    mutationFn: ({ weekStart, locale }: InsightTextsVariables) =>
      api.writeInsightTexts(weekStart, { locale }),
    onSuccess: async (insights: WeeklyInsights) => {
      queryClient.setQueryData<WeeklyInsightsResponse>(insightKeys.current, (cached) =>
        cached?.insights?.weekStart === insights.weekStart ? { ...cached, insights } : cached,
      );
      await queryClient.invalidateQueries({ queryKey: entitlementsKeys.entitlements });
    },
  } as const;
}
