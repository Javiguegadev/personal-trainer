/**
 * The weekly challenges, points and achievements on the device (spec 036): one cached response for Progress,
 * Today and "Logros", kept offline (AC16). Its key hangs from the review's, so whatever refetches the review (a
 * logged meal or workout, a safety signal above all) refetches it too; the water, check-in and plan writes do
 * it by themselves (AC5). Choosing and the switch need a connection: never paused, queued or retried.
 */
import type {
  ChallengesResponse,
  ChallengesSeenRequest,
  ChallengesSettings,
  ChooseChallengeRequest,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { ApiClient } from './client';
import { challengesKey } from './keys';
import { isRejected } from './weights';

const online = { networkMode: 'always', retry: false } as const;

export function challengesQueryOptions(api: ApiClient, today: string) {
  return queryOptions({
    queryKey: challengesKey,
    queryFn: () => api.getChallenges({ today }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

export interface ChooseChallengeVariables extends ChooseChallengeRequest {
  weekStart: string;
}

/** "Elegir", "Cambiar" and "Dejarlo" (AC3). A refusal means the week moved on: it is read again (AC4). */
export function chooseChallengeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ weekStart, ...body }: ChooseChallengeVariables) =>
      api.chooseChallenge(weekStart, body),
    onSuccess: async (response: ChallengesResponse) => {
      // A read that started before the choice would bring the old one back
      await queryClient.cancelQueries({ queryKey: challengesKey });
      queryClient.setQueryData(challengesKey, response);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: challengesKey }),
  };
}

/** What the app has just told leaves the cache at once, so it is told once (AC7, AC10). */
export function challengesSeenMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (seen: ChallengesSeenRequest) => api.markChallengesSeen(seen),
    onMutate: (seen: ChallengesSeenRequest) => {
      queryClient.setQueryData<ChallengesResponse>(challengesKey, (cached) =>
        cached ? { ...cached, unseen: withoutSeen(cached.unseen, seen) } : cached,
      );
    },
  };
}

export const withoutSeen = (
  unseen: ChallengesResponse['unseen'],
  seen: ChallengesSeenRequest,
): ChallengesResponse['unseen'] => ({
  challenges: unseen.challenges.filter((c) => !seen.challenges.includes(c.weekStart)),
  achievements: unseen.achievements.filter((code) => !seen.achievements.includes(code)),
  recognised: unseen.recognised.filter((code) => !seen.achievements.includes(code)),
});

/** "Retos y logros" (AC17): off, everything goes at once; on, it is read again. */
export function challengesSettingsMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (settings: ChallengesSettings) => api.setChallengesSettings(settings),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: challengesKey }),
  };
}
