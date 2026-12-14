/**
 * The strength standing (spec 024): one cached standing per locale, kept in the offline cache so the
 * "Tu posición" card, "Ligas" and the celebration work without coverage (AC15); a completed set
 * updates it on the device as the server will (`standingWithRecord`); the comparison setting is an
 * optimistic write queued offline, its defaults registered by key so it survives a restart (AC13).
 */
import type {
  Locale,
  MeResponse,
  SetValues,
  StrengthComparison,
  StrengthGroup,
  StrengthStandingResponse,
} from '@pt/contracts';
import { bodyWeightOn, standingWithRecord, type DeviceContext, type WeightPoint } from '@pt/core';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { strengthKey } from './keys';
import { isRejected } from './weights';

export const strengthKeys = {
  /** Every cached standing (one per locale: the lifts' names are in it). */
  all: strengthKey,
  /** No day in the key: the standing of yesterday is still shown offline today (AC15). */
  standing: (locale: Locale) => [...strengthKey, 'standing', locale] as const,
  /** The last write the API rejected, until the user dismisses it. */
  rejected: ['strength-rejected'] as const,
  /** Prefix of the mutations. */
  mutations: strengthKey,
  comparison: [...strengthKey, 'comparison'] as const,
};

export interface SetStrengthComparisonVariables {
  enabled: boolean;
  /** Only for sex `other` (D5); left out, the stored group stays. */
  group?: StrengthGroup | null;
}

/** A write the API refused: the optimistic change was undone. */
export interface RejectedStrengthWrite {
  /** `errors.<code>` in i18n. */
  code: string;
  fields: Readonly<Record<string, string>>;
}

/** `today` is the device's day (D11); it is read on every fetch, so it is not in the key. */
export function strengthStandingQueryOptions(api: ApiClient, locale: Locale, today: string) {
  return queryOptions({
    queryKey: strengthKeys.standing(locale),
    queryFn: () => api.getStrengthStanding({ locale, today }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

/**
 * What the device knows to place a set offline (AC15, M3 of the domain review): the cached profile,
 * whose flags `effectiveStatus` reads again, and today's body weight as the server picks it (the
 * closest weight log entry within ±30 days, else the profile weight). Null without a profile.
 */
export function strengthDeviceContext(
  me: Pick<MeResponse, 'profile'> | undefined,
  weights: readonly WeightPoint[] | undefined,
  today: string,
): DeviceContext | null {
  const profile = me?.profile;
  if (!profile) return null;
  return {
    today,
    profile: {
      sex: profile.sex,
      birthDate: profile.birthDate,
      safetyFlags: profile.safetyFlags,
      heightCm: profile.heightCm,
    },
    bodyWeightKg: bodyWeightOn(weights ?? [], today) ?? profile.weightKg,
  };
}

/**
 * AC15: a completed set of a weight exercise updates every cached standing at once, offline too (call
 * it for every completed set: one can beat the 12-month best without beating the all-time one). The
 * server computes the same once the session is saved; `computedAt` stays the server's.
 */
export function applySetToStanding(
  queryClient: QueryClient,
  record: { exerciseId: string; set: SetValues },
  context: DeviceContext,
): void {
  queryClient.setQueriesData<StrengthStandingResponse>(
    { queryKey: strengthKeys.all },
    (standing) => (standing ? standingWithRecord(standing, record, context) : standing),
  );
}

/**
 * The cached standing after the setting changes, before the server answers: switched off, nothing is
 * compared any more (AC13); switched on, the lifts come with the refetch. A safety status stays: it
 * comes before the setting (`standingStatus`).
 */
export function withComparison(
  standing: StrengthStandingResponse,
  variables: SetStrengthComparisonVariables,
): StrengthStandingResponse {
  const comparison: StrengthComparison = {
    enabled: variables.enabled,
    group: variables.group === undefined ? standing.comparison.group : variables.group,
  };
  const settingStatus =
    standing.status === 'on' || standing.status === 'off' || standing.status === 'choose_group';
  if (!variables.enabled && settingStatus) {
    return { ...standing, comparison, status: 'off', group: null, overall: null, lifts: [] };
  }
  return { ...standing, comparison };
}

export function registerStrengthMutations(queryClient: QueryClient, api: ApiClient): void {
  type Context = { previous: [readonly unknown[], StrengthStandingResponse | undefined][] };

  queryClient.setMutationDefaults(strengthKeys.comparison, {
    // One write at a time, in the order they were made (spec 005 queue, its own scope).
    scope: { id: 'strength' },
    retry: (_failureCount: number, error: unknown) => !isRejected(error),
    retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
    mutationFn: ({ enabled, group }: SetStrengthComparisonVariables) =>
      api.setStrengthComparison(group === undefined ? { enabled } : { enabled, group }),
    onMutate: async (variables: SetStrengthComparisonVariables): Promise<Context> => {
      // A standing request in flight would overwrite the optimistic change with older data.
      await queryClient.cancelQueries({ queryKey: strengthKeys.all });
      queryClient.setQueryData(strengthKeys.rejected, null);
      const previous = queryClient.getQueriesData<StrengthStandingResponse>({
        queryKey: strengthKeys.all,
      });
      queryClient.setQueriesData<StrengthStandingResponse>({ queryKey: strengthKeys.all }, (s) =>
        s ? withComparison(s, variables) : s,
      );
      return { previous };
    },
    onError: (
      error: unknown,
      _variables: SetStrengthComparisonVariables,
      context: Context | undefined,
    ) => {
      // Only a refusal gets here (the rest is retried): undo the optimistic change and say why.
      for (const [key, standing] of context?.previous ?? [])
        queryClient.setQueryData(key, standing);
      const rejected: RejectedStrengthWrite = {
        code: isApiError(error) ? error.code : 'internal_error',
        fields: isApiError(error) ? error.fields : {},
      };
      queryClient.setQueryData(strengthKeys.rejected, rejected);
    },
    onSettled: async () => {
      // With more writes queued, a refetch now would drop their optimistic changes for a moment.
      if (queryClient.isMutating({ mutationKey: strengthKeys.mutations }) > 1) return;
      await queryClient.invalidateQueries({ queryKey: strengthKeys.all });
    },
  });
}

/** Removes the notice of a rejected write once the user has seen it. */
export function dismissStrengthRejection(queryClient: QueryClient): void {
  queryClient.setQueryData(strengthKeys.rejected, null);
}
