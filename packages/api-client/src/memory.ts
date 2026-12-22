/**
 * The AI's memory (spec 032): one cached list for "Lo que recuerdo", kept offline so it still shows
 * without a connection (AC13). Every write needs a connection: never paused, queued or retried (the
 * screens disable them offline).
 */
import type {
  Memory,
  MemoryDecision,
  MemoryListResponse,
  MemoryPatternDecision,
  MemoryProposeRequest,
  MemoryProposeResponse,
  MemorySaveResponse,
  MemorySettings,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { isRejected } from './weights';

export const memoryKeys = {
  /** `GET /me/memories`: one entry whatever the day, so the last list shows offline. */
  list: ['memories'] as const,
};

export function memoriesQueryOptions(api: ApiClient, today: string, timeZone: string) {
  return queryOptions({
    queryKey: memoryKeys.list,
    queryFn: () => api.listMemories({ today, timeZone }),
    retry: (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2,
  });
}

export type DecideMemoryVariables = MemoryDecision & { id: string };

export interface UpdateMemoryVariables {
  id: string;
  text: string;
}

/** The list with a memory in its place by status (null: taken out). */
export function withMemory(
  list: MemoryListResponse,
  id: string,
  memory: Memory | null,
): MemoryListResponse {
  const others = (rows: Memory[]) => rows.filter((m) => m.id !== id);
  const replaced = (rows: Memory[], status: Memory['status']) => {
    if (memory?.status !== status) return others(rows);
    // An edit keeps its place; a memory just confirmed goes first, as the API lists it.
    return rows.some((m) => m.id === id)
      ? rows.map((m) => (m.id === id ? memory : m))
      : [memory, ...rows];
  };
  return {
    ...list,
    proposals: replaced(list.proposals, 'proposed'),
    active: replaced(list.active, 'active'),
  };
}

const online = { networkMode: 'always', retry: false } as const;

const cachedList =
  (queryClient: QueryClient) => (update: (list: MemoryListResponse) => MemoryListResponse) =>
    queryClient.setQueryData<MemoryListResponse>(memoryKeys.list, (list) => list && update(list));

/** After a refusal that says the list changed elsewhere (404, 409), it is read again. */
function refetchOnConflict(queryClient: QueryClient) {
  return async (error: unknown) => {
    if (isApiError(error) && (error.status === 404 || error.status === 409)) {
      await queryClient.invalidateQueries({ queryKey: memoryKeys.list });
    }
  };
}

/**
 * Sends the user's own sentence after an answer or a started job (AC1). Nobody waits for it and it
 * never shows an error: any failure is an empty result (AC2).
 */
export function proposeMemoriesMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: async (body: MemoryProposeRequest): Promise<MemoryProposeResponse> => {
      try {
        return await api.proposeMemories(body);
      } catch {
        return { proposals: [], pointers: [] };
      }
    },
    onSuccess: ({ proposals }: MemoryProposeResponse) => {
      cachedList(queryClient)((list) => ({
        ...list,
        proposals: [...proposals, ...list.proposals],
      }));
    },
  };
}

/** "Recordar" (with the edited text) or "No recordar" (AC8). */
export function decideMemoryMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, ...decision }: DecideMemoryVariables) => api.decideMemory(id, decision),
    onSuccess: ({ memory }: MemorySaveResponse, { id }: DecideMemoryVariables) => {
      cachedList(queryClient)((list) => withMemory(list, id, memory));
    },
    onError: refetchOnConflict(queryClient),
  };
}

/** The same for a habit read from the logs (AC5). */
export function decideMemoryPatternMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (decision: MemoryPatternDecision) => api.decideMemoryPattern(decision),
    onSuccess: ({ memory }: MemorySaveResponse, { patternKey }: MemoryPatternDecision) => {
      cachedList(queryClient)((list) => ({
        ...list,
        patterns: list.patterns.filter((p) => p.key !== patternKey),
        active: memory ? [memory, ...list.active] : list.active,
      }));
    },
    onError: refetchOnConflict(queryClient),
  };
}

/** "Editar" on an active memory (AC9). */
export function updateMemoryMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, text }: UpdateMemoryVariables) => api.updateMemory(id, { text }),
    onSuccess: ({ memory }: MemorySaveResponse, { id }: UpdateMemoryVariables) => {
      cachedList(queryClient)((list) => withMemory(list, id, memory));
    },
    onError: refetchOnConflict(queryClient),
  };
}

/** "Borrar" (AC9), once the time to undo has passed. */
export function deleteMemoryMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (id: string) => api.deleteMemory(id),
    onSuccess: (_: void, id: string) => {
      cachedList(queryClient)((list) => withMemory(list, id, null));
    },
  };
}

/** "Borrar todo lo que recuerdo" (AC9). The habits of the logs may be proposed again. */
export function deleteAllMemoriesMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: () => api.deleteAllMemories(),
    onSuccess: async () => {
      cachedList(queryClient)((list) => ({ ...list, proposals: [], active: [] }));
      await queryClient.invalidateQueries({ queryKey: memoryKeys.list });
    },
  };
}

/** "Usar lo que recuerdo" (AC12): the patterns come and go with it. */
export function memorySettingsMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (settings: MemorySettings) => api.setMemorySettings(settings),
    onSuccess: async ({ enabled }: MemorySettings) => {
      cachedList(queryClient)((list) => ({
        ...list,
        enabled,
        patterns: enabled ? list.patterns : [],
      }));
      await queryClient.invalidateQueries({ queryKey: memoryKeys.list });
    },
  };
}
