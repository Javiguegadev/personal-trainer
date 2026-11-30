/**
 * The way out of the numbers-hidden mode (spec 017): "No me refería a eso" and "Volver a ver las
 * cifras". The lift needs a connection: it is never paused, queued or retried (the screen disables it
 * offline, AC5), and it changes `/me` and the weekly review.
 */
import type { MeResponse, SoftStopLiftRequest } from '@pt/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { meKey, reviewKey } from './keys';

/**
 * After the lift (AC6, AC8): the new `/me` shows at once (the numbers come back on every screen that
 * reads its flags), and the review is fetched again, so the review and the streak return.
 */
export async function afterSoftStopLifted(queryClient: QueryClient, me: MeResponse): Promise<void> {
  queryClient.setQueryData(meKey, me);
  await queryClient.invalidateQueries({ queryKey: reviewKey });
}

/** After a 409 `soft_stop_locked` (AC7): `/me` is fetched again, so the screen shows the status. */
export async function afterSoftStopLocked(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: meKey });
}

/** The lift (AC5–AC7): never paused and replayed later (`networkMode: 'always'`), never retried. */
export function liftSoftStopMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    networkMode: 'always',
    retry: false,
    mutationFn: (body: SoftStopLiftRequest) => api.liftSoftStop(body),
    onSuccess: (me: MeResponse) => afterSoftStopLifted(queryClient, me),
    onError: async (error: unknown) => {
      if (isApiError(error) && error.code === 'soft_stop_locked') {
        await afterSoftStopLocked(queryClient);
      }
    },
  } as const;
}
