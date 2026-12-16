import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  ClientProposalResponseSchema,
  ClientProposalsResponseSchema,
  MeResponseSchema,
  ProposalAcceptRequestSchema,
  ProposalIdParamSchema,
  ProposalRejectRequestSchema,
} from '@pt/contracts';
import type { Context } from 'hono';
import type { Deps } from '../../deps';
import { apiError, createRouter, type AuthEnv } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createCatalogCache } from '../../services/foods';
import {
  acceptProposal,
  listClientProposals,
  rejectProposal,
  type ProposalFailure,
} from '../../services/proposals';
import { removeTargetOverride } from '../../services/targets';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

const proposal = (description: string) => ({
  description,
  content: { 'application/json': { schema: ClientProposalResponseSchema } },
});

const DECIDED = '`proposal_decided` (decided or withdrawn) or `proposal_expired` (AC15, AC18, D34)';

function refused(c: Context<AuthEnv>, { status, code, fields }: ProposalFailure) {
  return apiError(c, status, code, fields);
}

/**
 * A professional's proposals, the client's side (spec 022 part b): read them (AC14), accept them
 * through the planner's, the routine's and the override's writes (AC15–AC17) or reject them with a
 * reason (AC18). Nothing changes until the client accepts; "Volver a mis objetivos calculados" ends an
 * accepted override (AC17). Every route needs the current consent.
 */
export function proposalRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const getCatalog = createCatalogCache(deps.store, deps.now);

  const getProposals = createRoute({
    method: 'get',
    path: '/me/proposals',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    responses: {
      200: {
        description: 'Newest first: the pending ones and the decisions of the last 60 days (AC14)',
        content: { 'application/json': { schema: ClientProposalsResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const acceptRoute = createRoute({
    method: 'post',
    path: '/me/proposals/{id}/accept',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: {
      params: ProposalIdParamSchema,
      body: { content: { 'application/json': { schema: ProposalAcceptRequestSchema } } },
    },
    responses: {
      200: proposal('Accepted and applied (AC15–AC17)'),
      400: error('Invalid body, or adding would pass the day limits (`replacePlanned`)'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No pending proposal of that id for this client'),
      409: error(`${DECIDED}; \`stale\`: the routine or the client changed since (AC16, AC17)`),
    },
  });

  const rejectRoute = createRoute({
    method: 'post',
    path: '/me/proposals/{id}/reject',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: {
      params: ProposalIdParamSchema,
      body: { content: { 'application/json': { schema: ProposalRejectRequestSchema } } },
    },
    responses: {
      200: proposal('Rejected, with the reason the professional sees (AC18)'),
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No proposal of that id for this client'),
      409: error(DECIDED),
    },
  });

  const deleteOverride = createRoute({
    method: 'delete',
    path: '/me/target-override',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    responses: {
      200: {
        description:
          'The computed targets in use again (AC17); the same answer when no override was in place',
        content: { 'application/json': { schema: MeResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  return createRouter()
    .openapi(deleteOverride, async (c) =>
      c.json(await removeTargetOverride(deps, c.var.user.userId), 200),
    )
    .openapi(getProposals, async (c) =>
      c.json(await listClientProposals(deps, c.var.user.userId), 200),
    )
    .openapi(acceptRoute, async (c) => {
      const result = await acceptProposal(
        deps,
        await getCatalog(),
        c.var.user.userId,
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      if ('failure' in result) return refused(c, result.failure);
      return c.json(result, 200);
    })
    .openapi(rejectRoute, async (c) => {
      const { reason } = c.req.valid('json');
      const result = await rejectProposal(deps, c.var.user.userId, c.req.valid('param').id, reason);
      if ('failure' in result) return refused(c, result.failure);
      return c.json(result, 200);
    });
}
