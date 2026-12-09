/**
 * Proposals (spec 022 part b): a professional sends a plan, a routine or targets within the link's
 * scopes; the client accepts or rejects them, and nothing changes until they accept. Every write
 * needs a connection: never paused, queued or retried (the screens disable them offline). The
 * professional's list of a client lives under the `pro-client` keys, so it is kept in memory only and
 * removed when the link ends.
 */
import type {
  ClientProposal,
  ClientProposalResponse,
  ClientProposalsResponse,
  MeResponse,
  ProposalKind,
  ProposalRequest,
  ProProposalResponse,
  ProProposalsResponse,
} from '@pt/contracts';
import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { meKey, proposalsKey, reviewKey } from './keys';
import { planKeys } from './plan';
import { afterProRefusal, proKeys } from './professional';
import { trainingKeys } from './training';
import { isRejected } from './weights';

export const proposalKeys = {
  /** `GET /me/proposals`: the proposals the user received as a client. */
  mine: proposalsKey,
  /** `GET /pro/clients/{clientId}/proposals`: under the client's keys (never saved on the device). */
  sent: (clientId: string) => [...proKeys.client(clientId), 'proposals'] as const,
};

/** Refusals (4xx) are not retried; a lost connection or a 5xx twice. */
const retry = (failureCount: number, error: unknown) => !isRejected(error) && failureCount < 2;

/** The writes need a connection: never paused and replayed later, never retried. */
const online = { networkMode: 'always', retry: false } as const;

export function proposalsQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: proposalKeys.mine, queryFn: () => api.proposals(), retry });
}

export function proProposalsQueryOptions(api: ApiClient, clientId: string) {
  return queryOptions({
    queryKey: proposalKeys.sent(clientId),
    queryFn: () => api.proProposals(clientId),
    retry,
  });
}

/** The pending proposals, oldest first: the Today card shows the first one (AC14). */
export function pendingProposals(response: ClientProposalsResponse | undefined): ClientProposal[] {
  return (response?.proposals ?? [])
    .filter((p) => p.status === 'pending')
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

// ── The professional's side (AC11–AC13, AC18) ───────────────────────────────────────────────────

export interface SendProposalVariables {
  clientId: string;
  body: ProposalRequest;
}

/**
 * "Enviar propuesta". The list of that client is fetched again; a 400 is for the form to show next to
 * its fields, a 403 or 404 refetches the professional side and the clients (AC21), a 409
 * (`proposals_limit`, `stale`) the list.
 */
export function sendProposalMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ clientId, body }: SendProposalVariables) => api.sendProposal(clientId, body),
    onSuccess: async (_: ProProposalResponse, { clientId }: SendProposalVariables) => {
      await queryClient.invalidateQueries({ queryKey: proposalKeys.sent(clientId) });
    },
    onError: async (error: unknown, { clientId }: SendProposalVariables) => {
      if (isApiError(error, 'proposals_limit') || isApiError(error, 'stale')) {
        await queryClient.invalidateQueries({ queryKey: proposalKeys.sent(clientId) });
      }
      await afterProRefusal(queryClient, error);
    },
  };
}

export interface WithdrawProposalVariables {
  clientId: string;
  id: string;
}

/** "Retirar" a pending proposal (AC18): the list shows it withdrawn at once. */
export function withdrawProposalMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id }: WithdrawProposalVariables) => api.withdrawProposal(id),
    onSuccess: ({ proposal }: ProProposalResponse, { clientId }: WithdrawProposalVariables) => {
      queryClient.setQueryData<ProProposalsResponse>(
        proposalKeys.sent(clientId),
        (cached) =>
          cached && {
            ...cached,
            proposals: cached.proposals.map((p) => (p.id === proposal.id ? proposal : p)),
          },
      );
    },
    onError: async (error: unknown, { clientId }: WithdrawProposalVariables) => {
      await queryClient.invalidateQueries({ queryKey: proposalKeys.sent(clientId) });
      await afterProRefusal(queryClient, error);
    },
  };
}

// ── The client's side (AC14–AC18) ────────────────────────────────────────────────────────────────

/** The decided proposal in place of the pending one. */
function setDecided(queryClient: QueryClient, proposal: ClientProposal) {
  queryClient.setQueryData<ClientProposalsResponse>(
    proposalKeys.mine,
    (cached) =>
      cached && {
        proposals: cached.proposals.map((p) => (p.id === proposal.id ? proposal : p)),
      },
  );
}

/** What an accepted proposal changed: the plan, the routine, or the targets and the review. */
async function afterAccepted(queryClient: QueryClient, kind: ProposalKind) {
  const keys: (readonly string[])[] =
    kind === 'plan'
      ? [planKeys.plan]
      : kind === 'routine'
        ? [trainingKeys.program]
        : [meKey, reviewKey];
  await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export interface AcceptProposalVariables {
  id: string;
  kind: ProposalKind;
  /** A plan's "Reemplazar lo planificado" (AC15); "Añadir" otherwise. */
  replacePlanned?: boolean;
}

/**
 * "Aceptar" (AC15–AC17). A 409 (decided, expired, `stale`) or 404 fetches the list again, and a
 * `stale` routine the routine too; a 400 `replacePlanned` is for the screen to offer "Reemplazar".
 */
export function acceptProposalMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, kind, replacePlanned }: AcceptProposalVariables) =>
      api.acceptProposal(id, kind === 'plan' ? { replacePlanned: replacePlanned ?? false } : {}),
    onSuccess: async ({ proposal }: ClientProposalResponse, { kind }: AcceptProposalVariables) => {
      setDecided(queryClient, proposal);
      await afterAccepted(queryClient, kind);
    },
    onError: async (error: unknown, { kind }: AcceptProposalVariables) => {
      if (isApiError(error) && [404, 409].includes(error.status)) {
        await queryClient.invalidateQueries({ queryKey: proposalKeys.mine });
        if (kind === 'routine' && isApiError(error, 'stale')) {
          await queryClient.invalidateQueries({ queryKey: trainingKeys.program });
        }
      }
    },
  };
}

export interface RejectProposalVariables {
  id: string;
  reason: string | null;
}

/** "Rechazar" with an optional reason the professional sees (AC18). */
export function rejectProposalMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: ({ id, reason }: RejectProposalVariables) => api.rejectProposal(id, { reason }),
    onSuccess: ({ proposal }: ClientProposalResponse) => setDecided(queryClient, proposal),
    onError: async (error: unknown) => {
      if (isApiError(error) && [404, 409].includes(error.status)) {
        await queryClient.invalidateQueries({ queryKey: proposalKeys.mine });
      }
    },
  };
}

/** "Volver a mis objetivos calculados" (AC17): the new `/me`, and the review again. */
export function removeTargetOverrideMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    ...online,
    mutationFn: () => api.removeTargetOverride(),
    onSuccess: async (me: MeResponse) => {
      queryClient.setQueryData(meKey, me);
      await queryClient.invalidateQueries({ queryKey: reviewKey });
    },
  };
}
