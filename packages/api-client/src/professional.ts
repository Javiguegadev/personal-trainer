/**
 * Professional accounts (spec 022 part a): the professional side of the account, the client's links
 * and codes, "Panel profesional" and the read-only view of a client. Every write needs a connection:
 * never paused, queued or retried (the screens disable them offline). A client's data read by a
 * professional is another person's health data: the app keeps the `pro-client` queries in memory
 * only, and they are removed when the link ends.
 */
import type {
  ClientProLinksResponse,
  ProClient,
  ProClientOverviewQuery,
  ProClientsResponse,
  ProfessionalRequest,
  ProfessionalResponse,
  ProLinkAcceptRequest,
  ProLinkCodeResponse,
  ProLinkRedeemRequest,
  ProLinkRedeemResponse,
  ProScope,
} from '@pt/contracts';
import { keepPreviousData, queryOptions, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { proposalsKey } from './keys';
import { isRejected } from './weights';

export const proKeys = {
  /** `GET /me/professional`: the user's own professional side. */
  professional: ['professional'] as const,
  /** `GET /me/pro-links`: the user's links as a client. */
  links: ['pro-links'] as const,
  /** `GET /pro/clients`: "Panel profesional". */
  clients: ['pro-clients'] as const,
  /** Every read of one client (overview and days), removed together when the link ends. */
  client: (clientId: string) => ['pro-client', clientId] as const,
  overview: (clientId: string, { from, to }: ProClientOverviewQuery) =>
    ['pro-client', clientId, 'overview', from, to] as const,
  day: (clientId: string, date: string) => ['pro-client', clientId, 'day', date] as const,
};

/** The first part of the query keys the app must never save on the device. */
export const PRO_CLIENT_KEY_ROOT = 'pro-client';

/** Refusals (4xx) are not retried; a lost connection or a 5xx twice. */
const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

/** The writes need a connection: never paused and replayed later, never retried. */
const online = { networkMode: 'always', retry: false } as const;

/** The 403 of every `/pro/*` route for a caller who is not an approved professional (AC2, AC21). */
export function isProAccessRefused(error: unknown): boolean {
  return (
    isApiError(error, 'not_professional') ||
    isApiError(error, 'professional_pending') ||
    isApiError(error, 'professional_suspended')
  );
}

export function professionalQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: proKeys.professional, queryFn: () => api.professional(), retry });
}

export function proLinksQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: proKeys.links, queryFn: () => api.proLinks(), retry });
}

export function proClientsQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: proKeys.clients, queryFn: () => api.proClients(), retry });
}

/** A range of the week view of a client; the previous range shows while the next one loads. */
export function proClientOverviewQueryOptions(
  api: ApiClient,
  clientId: string,
  range: ProClientOverviewQuery,
) {
  return queryOptions({
    queryKey: proKeys.overview(clientId, range),
    queryFn: () => api.proClientOverview(clientId, range),
    retry,
    placeholderData: keepPreviousData,
  });
}

export function proClientDayQueryOptions(api: ApiClient, clientId: string, date: string) {
  return queryOptions({
    queryKey: proKeys.day(clientId, date),
    queryFn: () => api.proClientDay(clientId, date),
    retry,
  });
}

// ── The professional side of the account (AC1, AC2) ──────────────────────────────────────────────

/**
 * "Soy nutricionista o entrenador" → "Enviar" (AC1). The pending request shows at once; a 409 (one
 * was sent on another device) fetches the professional side again.
 */
export function requestProfessionalMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (body: ProfessionalRequest) => api.requestProfessional(body),
    onSuccess: (response: ProfessionalResponse) => {
      queryClient.setQueryData(proKeys.professional, response);
    },
    onError: async (error: unknown) => {
      if (isApiError(error, 'professional_exists')) {
        await queryClient.invalidateQueries({ queryKey: proKeys.professional });
      }
    },
  };
}

// ── The client's links (AC3, AC5, AC6, AC7, AC22) ───────────────────────────────────────────────

/** A link change (accept, scopes, end) refused because the server holds something else: refetch. */
async function afterLinkConflict(queryClient: QueryClient, error: unknown): Promise<void> {
  if (isApiError(error) && [403, 404, 409].includes(error.status)) {
    await queryClient.invalidateQueries({ queryKey: proKeys.links });
  }
}

/**
 * Every link change answers the whole list (D16): it replaces the cached one. Ending a link or
 * narrowing its scopes withdraws the proposals that no longer fit (D39): they are fetched again.
 */
function setLinks(queryClient: QueryClient, response: ClientProLinksResponse): void {
  queryClient.setQueryData(proKeys.links, response);
  void queryClient.invalidateQueries({ queryKey: proposalsKey });
}

/**
 * "Dar acceso a un profesional" (AC3). The code is shown once, from the mutation's data (D4); the
 * list keeps only its expiry. A 403 `adult_only` (AC22) fetches the list again.
 */
export function createLinkCodeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: () => api.createLinkCode(),
    onSuccess: ({ expiresAt }: ProLinkCodeResponse) => {
      queryClient.setQueryData<ClientProLinksResponse>(
        proKeys.links,
        (cached) => cached && { ...cached, codeExpiresAt: expiresAt },
      );
    },
    onError: (error: unknown) => afterLinkConflict(queryClient, error),
  };
}

export type AcceptProLinkVariables = { id: string } & ProLinkAcceptRequest;

/** "Aceptar" with the scopes and the consent checkbox (AC5); 409 `scope_taken` (AC7). */
export function acceptProLinkMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, ...body }: AcceptProLinkVariables) => api.acceptProLink(id, body),
    onSuccess: (response: ClientProLinksResponse) => setLinks(queryClient, response),
    onError: (error: unknown) => afterLinkConflict(queryClient, error),
  };
}

export interface ChangeProLinkScopesVariables {
  id: string;
  scopes: ProScope[];
}

/** "Cambiar acceso" (AC6). */
export function changeProLinkScopesMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, scopes }: ChangeProLinkScopesVariables) =>
      api.changeProLinkScopes(id, { scopes }),
    onSuccess: (response: ClientProLinksResponse) => setLinks(queryClient, response),
    onError: (error: unknown) => afterLinkConflict(queryClient, error),
  };
}

/** "Rechazar" a pending link or "Quitar acceso" to an active one (AC5, AC6, D15). */
export function endProLinkMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (id: string) => api.endProLink(id),
    onSuccess: (response: ClientProLinksResponse) => setLinks(queryClient, response),
    onError: (error: unknown) => afterLinkConflict(queryClient, error),
  };
}

// ── "Panel profesional" (AC4, AC6, AC7, AC8) ────────────────────────────────────────────────────

/**
 * A `/pro/*` write refused: a 403 (no longer an approved professional, AC2) fetches the professional
 * side and the clients again, so Perfil and the panel show the status; a 404 or 409 fetches the clients.
 */
export async function afterProRefusal(queryClient: QueryClient, error: unknown): Promise<void> {
  if (isProAccessRefused(error)) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: proKeys.professional }),
      queryClient.invalidateQueries({ queryKey: proKeys.clients }),
    ]);
  } else if (isApiError(error) && [404, 409].includes(error.status)) {
    await queryClient.invalidateQueries({ queryKey: proKeys.clients });
  }
}

/** The clients list with this client in place of the one of its link, or added first. */
export function withProClient(response: ProClientsResponse, client: ProClient): ProClientsResponse {
  const listed = response.clients.some((c) => c.linkId === client.linkId);
  return {
    ...response,
    clients: listed
      ? response.clients.map((c) => (c.linkId === client.linkId ? client : c))
      : [client, ...response.clients],
  };
}

/**
 * "Añadir cliente" (AC4): the new client shows at once ("Esperando a que acepte"), then the list is
 * fetched again. 404, 409 `client_limit` and 429 are for the form to show.
 */
export function redeemLinkCodeMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (body: ProLinkRedeemRequest) => api.redeemLinkCode(body),
    onSuccess: async ({ client }: ProLinkRedeemResponse) => {
      queryClient.setQueryData<ProClientsResponse>(
        proKeys.clients,
        (cached) => cached && withProClient(cached, client),
      );
      await queryClient.invalidateQueries({ queryKey: proKeys.clients });
    },
    onError: async (error: unknown) => {
      if (isProAccessRefused(error)) await afterProRefusal(queryClient, error);
    },
  };
}

export interface SetProClientLabelVariables {
  linkId: string;
  clientLabel: string;
}

/** The private label of a client. */
export function setProClientLabelMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ linkId, clientLabel }: SetProClientLabelVariables) =>
      api.setProClientLabel(linkId, { clientLabel }),
    onSuccess: (response: ProClientsResponse) => {
      queryClient.setQueryData(proKeys.clients, response);
    },
    onError: (error: unknown) => afterProRefusal(queryClient, error),
  };
}

/**
 * The professional ends a link or withdraws a request (AC6, D15). Nothing read of that client is left
 * in memory.
 */
export function endProClientMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: (linkId: string) => api.endProClient(linkId),
    onSuccess: (response: ProClientsResponse, linkId: string) => {
      const clientId = queryClient
        .getQueryData<ProClientsResponse>(proKeys.clients)
        ?.clients.find((c) => c.linkId === linkId)?.clientId;
      queryClient.setQueryData(proKeys.clients, response);
      if (clientId) queryClient.removeQueries({ queryKey: proKeys.client(clientId) });
    },
    onError: (error: unknown) => afterProRefusal(queryClient, error),
  };
}
