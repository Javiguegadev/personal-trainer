/**
 * The water counter (spec 023): one cached day per date (Today's card and the day's detail),
 * optimistic writes computed on the device (AC8, D9), and mutation defaults registered by key so a
 * write queued offline is sent after a restart.
 */
import type {
  WaterDayResponse,
  WaterEntry,
  WaterEntrySaveResponse,
  WaterEntryUpsertRequest,
  WaterHotDayRequest,
  WaterHotDayResponse,
  WaterOwnTargetResponse,
} from '@pt/contracts';
import { withWaterEntries, withWaterTargetChange } from '@pt/core';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { challengesKey, waterKey } from './keys';
import { isRejected } from './weights';

export const waterKeys = {
  /** Every cached day. */
  all: waterKey,
  day: (date: string) => [...waterKey, date] as const,
  /** The last write the API rejected, until the user dismisses it. */
  rejected: ['water-rejected'] as const,
  /** Prefix of the four mutations. */
  mutations: waterKey,
  save: [...waterKey, 'save'] as const,
  remove: [...waterKey, 'remove'] as const,
  hotDay: [...waterKey, 'hot-day'] as const,
  target: [...waterKey, 'target'] as const,
};

export type SaveWaterEntryVariables = WaterEntryUpsertRequest & { id: string };

export interface DeleteWaterEntryVariables {
  id: string;
  /** The entry's day, whose cached totals change at once. */
  localDate: string;
  /** Device time of the delete: an older write cannot bring the entry back (AC8). */
  recordedAt: string;
  today: string;
}

export type SetWaterHotDayVariables = WaterHotDayRequest & { localDate: string };

export interface SetWaterTargetVariables {
  /** The user's own target in ml, or null to go back to the computed one (AC3). */
  ml: number | null;
}

/** A write the API refused: the optimistic change was undone. */
export interface RejectedWaterWrite {
  localDate: string | null;
  /** `errors.<code>` in i18n. */
  code: string;
  fields: Readonly<Record<string, string>>;
}

export function waterDayQueryOptions(api: ApiClient, date: string, today: string) {
  return queryOptions({
    queryKey: waterKeys.day(date),
    queryFn: () => api.getWaterDay({ date, today }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

/** The entry a save stores, shown at once (the API answers with the same, or a newer one). */
export function optimisticWaterEntry(variables: SaveWaterEntryVariables): WaterEntry {
  return {
    id: variables.id,
    localDate: variables.localDate,
    ml: variables.ml,
    drankAt: variables.drankAt,
    recordedAt: variables.recordedAt,
  };
}

/** The day with the entry `id` replaced by `entry`, or removed when it is null. */
export function withWaterEntry(
  day: WaterDayResponse,
  id: string,
  entry: WaterEntry | null,
): WaterDayResponse {
  const others = day.entries.filter((e) => e.id !== id);
  return withWaterEntries(day, entry ? [...others, entry] : others);
}

interface EntryContext {
  /** The entry before the optimistic change. */
  previous: WaterEntry | null;
}

/**
 * Registers the water mutations on the query client. Call it once, before any persisted mutation is
 * resumed: a mutation restored from storage finds its function through its key.
 */
export function registerWaterMutations(queryClient: QueryClient, api: ApiClient): void {
  const updateDay = (date: string, update: (day: WaterDayResponse) => WaterDayResponse) =>
    queryClient.setQueryData<WaterDayResponse>(waterKeys.day(date), (day) =>
      day ? update(day) : day,
    );
  const updateEveryDay = (update: (day: WaterDayResponse) => WaterDayResponse) =>
    queryClient.setQueriesData<WaterDayResponse>({ queryKey: waterKeys.all }, (day) =>
      day ? update(day) : day,
    );
  const reject = (localDate: string | null, error: unknown) => {
    const rejected: RejectedWaterWrite = {
      localDate,
      code: isApiError(error) ? error.code : 'internal_error',
      fields: isApiError(error) ? error.fields : {},
    };
    queryClient.setQueryData(waterKeys.rejected, rejected);
  };
  const start = async () => {
    // A day request in flight would overwrite the optimistic change with older data.
    await queryClient.cancelQueries({ queryKey: waterKeys.all });
    queryClient.setQueryData(waterKeys.rejected, null);
  };

  const shared = {
    // One write at a time, in the order they were made (spec 005 queue, its own scope).
    scope: { id: 'water' },
    retry: (_failureCount: number, error: unknown) => !isRejected(error),
    retryDelay: (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000),
    onSettled: async () => {
      // With more writes queued, a refetch now would drop their optimistic changes for a moment.
      if (queryClient.isMutating({ mutationKey: waterKeys.mutations }) > 1) return;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: waterKeys.all }),
        queryClient.invalidateQueries({ queryKey: challengesKey }),
      ]);
    },
  };

  const entryOnMutate = async (
    localDate: string,
    id: string,
    entry: WaterEntry | null,
  ): Promise<EntryContext> => {
    await start();
    const previous =
      queryClient
        .getQueryData<WaterDayResponse>(waterKeys.day(localDate))
        ?.entries.find((e) => e.id === id) ?? null;
    updateDay(localDate, (day) => withWaterEntry(day, id, entry));
    return { previous };
  };
  const entryOnError = (
    error: unknown,
    variables: { id: string; localDate: string },
    context: EntryContext | undefined,
  ) => {
    // Only a refusal gets here (the rest is retried): undo the optimistic change and say why.
    updateDay(variables.localDate, (day) =>
      withWaterEntry(day, variables.id, context?.previous ?? null),
    );
    reject(variables.localDate, error);
  };
  /** The writes of one entry still waiting, the one being answered included. */
  const queuedWrites = (id: string) =>
    queryClient
      .getMutationCache()
      .findAll({ mutationKey: waterKeys.mutations, status: 'pending' })
      .filter((mutation) => (mutation.state.variables as { id?: unknown } | undefined)?.id === id)
      .length;
  const entryOnSuccess = (
    data: WaterEntrySaveResponse,
    variables: { id: string; localDate: string },
  ) => {
    // A later write of the same entry is queued ("Deshacer" after a delete, D18): its optimistic
    // state stays until it is answered.
    if (queuedWrites(variables.id) > 1) return;
    // The stored entry can differ from the one sent: a later write from another device wins.
    updateDay(variables.localDate, (day) => withWaterEntry(day, variables.id, data.entry));
  };

  queryClient.setMutationDefaults(waterKeys.save, {
    ...shared,
    mutationFn: ({ id, ...body }: SaveWaterEntryVariables) => api.saveWaterEntry(id, body),
    onMutate: (variables: SaveWaterEntryVariables) =>
      entryOnMutate(variables.localDate, variables.id, optimisticWaterEntry(variables)),
    onError: entryOnError,
    onSuccess: entryOnSuccess,
  });
  queryClient.setMutationDefaults(waterKeys.remove, {
    ...shared,
    mutationFn: ({ id, recordedAt, today }: DeleteWaterEntryVariables) =>
      api.deleteWaterEntry(id, { recordedAt, today }),
    onMutate: ({ id, localDate }: DeleteWaterEntryVariables) => entryOnMutate(localDate, id, null),
    onError: entryOnError,
    onSuccess: entryOnSuccess,
  });

  queryClient.setMutationDefaults(waterKeys.hotDay, {
    ...shared,
    mutationFn: ({ localDate, ...body }: SetWaterHotDayVariables) =>
      api.setWaterHotDay(localDate, body),
    onMutate: async ({ localDate, hotDay }: SetWaterHotDayVariables) => {
      await start();
      const previous =
        queryClient.getQueryData<WaterDayResponse>(waterKeys.day(localDate))?.hotDay ?? !hotDay;
      updateDay(localDate, (day) => withWaterTargetChange(day, { hotDay }));
      return { previous };
    },
    onError: (
      error: unknown,
      { localDate }: SetWaterHotDayVariables,
      context: { previous: boolean } | undefined,
    ) => {
      if (context) {
        updateDay(localDate, (day) => withWaterTargetChange(day, { hotDay: context.previous }));
      }
      reject(localDate, error);
    },
    onSuccess: (data: WaterHotDayResponse, { localDate }: SetWaterHotDayVariables) => {
      updateDay(localDate, (day) => withWaterTargetChange(day, { hotDay: data.hotDay }));
    },
  });

  queryClient.setMutationDefaults(waterKeys.target, {
    ...shared,
    mutationFn: ({ ml }: SetWaterTargetVariables) => api.setWaterTarget({ ml }),
    onMutate: async ({ ml }: SetWaterTargetVariables) => {
      await start();
      const cached = queryClient.getQueriesData<WaterDayResponse>({ queryKey: waterKeys.all });
      const previous = cached.find(([, day]) => day)?.[1]?.targetInput.ownTargetMl ?? null;
      updateEveryDay((day) => withWaterTargetChange(day, { ownTargetMl: ml }));
      return { previous };
    },
    onError: (
      error: unknown,
      _variables: SetWaterTargetVariables,
      context: { previous: number | null } | undefined,
    ) => {
      const previous = context?.previous ?? null;
      updateEveryDay((day) => withWaterTargetChange(day, { ownTargetMl: previous }));
      reject(null, error);
    },
    onSuccess: (data: WaterOwnTargetResponse) => {
      updateEveryDay((day) => withWaterTargetChange(day, { ownTargetMl: data.ml }));
    },
  });
}

/** Removes the notice of a rejected write once the user has seen it. */
export function dismissWaterRejection(queryClient: QueryClient): void {
  queryClient.setQueryData(waterKeys.rejected, null);
}
