import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  ProClientDayParamSchema,
  ProClientDaySchema,
  ProClientOverviewQuerySchema,
  ProClientOverviewSchema,
  ProClientParamSchema,
  ProClientsResponseSchema,
  ProLinkIdParamSchema,
  ProLinkLabelRequestSchema,
  ProLinkRedeemRequestSchema,
  ProLinkRedeemResponseSchema,
} from '@pt/contracts';
import { proAccess } from '@pt/core';
import { createMiddleware } from 'hono/factory';
import type { Deps } from '../../deps';
import { apiError, createRouter, type AuthEnv } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import {
  endProLink,
  getClientDay,
  getClientOverview,
  listProClients,
  redeemLinkCode,
  setLinkLabel,
} from '../../services/professional';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

const clients = (description: string) => ({
  description,
  content: { 'application/json': { schema: ProClientsResponseSchema } },
});

const NOT_PRO =
  'Consent required, or `not_professional`, `professional_pending`, `professional_suspended`';
const NO_CLIENT = 'No such client for this professional: never a hint that the client exists';

/**
 * Checked on every request (AC2, AC21): an approved professional, not suspended. A suspension cuts
 * every client at once, since no `/pro/*` route answers anything else.
 */
function requireProfessional(deps: Deps) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const professional = await deps.store.getProfessional(c.var.user.userId);
    const refused = proAccess(professional?.status ?? null);
    if (refused) return apiError(c, 403, refused);
    await next();
  });
}

/**
 * Professional accounts, the professional's side (spec 022 part a): the clients, the code entry and
 * the read-only view of a client within the link's scopes (AC4, AC7, AC8, AC9, AC21). The link is
 * checked on every request: an ended one answers 404 at once (AC6).
 */
export function proRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const professional = requireProfessional(deps);

  const getClients = createRoute({
    method: 'get',
    path: '/pro/clients',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    responses: {
      200: clients('The pending and active clients with their last log day in scope (AC8)'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
    },
  });

  const postLink = createRoute({
    method: 'post',
    path: '/pro/links',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    request: {
      body: { content: { 'application/json': { schema: ProLinkRedeemRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The link `pending` until the client accepts it (AC4)',
        content: { 'application/json': { schema: ProLinkRedeemResponseSchema } },
      },
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
      404: error('An unknown, used or expired code, alike (AC4)'),
      409: error('`client_limit`: 15 clients in the beta (AC7)'),
      429: error('`rate_limited`: 10 wrong codes in an hour (AC4)'),
    },
  });

  const putLink = createRoute({
    method: 'put',
    path: '/pro/links/{id}',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    request: {
      params: ProLinkIdParamSchema,
      body: { content: { 'application/json': { schema: ProLinkLabelRequestSchema } } },
    },
    responses: {
      200: clients('The private label changed'),
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
      404: error('No open link of that id for this professional'),
    },
  });

  const deleteLink = createRoute({
    method: 'delete',
    path: '/pro/links/{id}',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    request: { params: ProLinkIdParamSchema },
    responses: {
      200: clients('A pending request withdrawn or an active link ended (AC6)'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
      404: error('No open link of that id for this professional'),
    },
  });

  const getOverview = createRoute({
    method: 'get',
    path: '/pro/clients/{clientId}/overview',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    request: { params: ProClientParamSchema, query: ProClientOverviewQuerySchema },
    responses: {
      200: {
        description: 'The range within the link scopes; a scope not held is null and not read',
        content: { 'application/json': { schema: ProClientOverviewSchema } },
      },
      400: error('Invalid range (`from` after `to`, or more than 31 days)'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
      404: error(NO_CLIENT),
    },
  });

  const getDay = createRoute({
    method: 'get',
    path: '/pro/clients/{clientId}/day/{date}',
    tags: ['pro'],
    middleware: [auth, consent, professional] as const,
    request: { params: ProClientDayParamSchema },
    responses: {
      200: {
        description: "One day's detail within the link scopes",
        content: { 'application/json': { schema: ProClientDaySchema } },
      },
      400: error('Invalid date'),
      401: error('Unauthenticated'),
      403: error(NOT_PRO),
      404: error(NO_CLIENT),
    },
  });

  return createRouter()
    .openapi(getClients, async (c) => c.json(await listProClients(deps, c.var.user.userId), 200))
    .openapi(postLink, async (c) => {
      const { code, clientLabel } = c.req.valid('json');
      const result = await redeemLinkCode(deps, c.var.user.userId, code, clientLabel);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      if (result === 'client_limit') return apiError(c, 409, 'client_limit');
      if (result === 'rate_limited') return apiError(c, 429, 'rate_limited');
      return c.json(result, 200);
    })
    .openapi(putLink, async (c) => {
      const { id } = c.req.valid('param');
      const { clientLabel } = c.req.valid('json');
      const result = await setLinkLabel(deps, c.var.user.userId, id, clientLabel);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      return c.json(result, 200);
    })
    .openapi(deleteLink, async (c) => {
      const result = await endProLink(deps, c.var.user.userId, c.req.valid('param').id);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      return c.json(result, 200);
    })
    .openapi(getOverview, async (c) => {
      const { clientId } = c.req.valid('param');
      const { from, to } = c.req.valid('query');
      const overview = await getClientOverview(deps, c.var.user.userId, clientId, from, to);
      if (!overview) return apiError(c, 404, 'not_found');
      return c.json(overview, 200);
    })
    .openapi(getDay, async (c) => {
      const { clientId, date } = c.req.valid('param');
      const day = await getClientDay(deps, c.var.user.userId, clientId, date);
      if (!day) return apiError(c, 404, 'not_found');
      return c.json(day, 200);
    });
}
