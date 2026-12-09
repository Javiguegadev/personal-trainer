import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  ClientProLinksResponseSchema,
  CONSENT_VERSION,
  ProfessionalRequestSchema,
  ProfessionalResponseSchema,
  ProLinkAcceptRequestSchema,
  ProLinkCodeResponseSchema,
  ProLinkIdParamSchema,
  ProLinkScopeRequestSchema,
} from '@pt/contracts';
import type { Context } from 'hono';
import type { Deps } from '../../deps';
import { apiError, createRouter, type AuthEnv } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import {
  acceptLink,
  changeLinkScopes,
  createLinkCode,
  endClientLink,
  getProfessional,
  listClientLinks,
  requestProfessional,
  type LinkChangeResult,
} from '../../services/professional';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

const links = (description: string) => ({
  description,
  content: { 'application/json': { schema: ClientProLinksResponseSchema } },
});

/** A scope change refused: the same answers for "Aceptar" and "Cambiar acceso". */
function linkChange(c: Context<AuthEnv>, result: LinkChangeResult) {
  switch (result) {
    case 'not_found':
      return apiError(c, 404, 'not_found');
    case 'scope_taken':
      return apiError(c, 409, 'scope_taken');
    case 'not_allowed':
      return apiError(c, 400, 'validation_error', { scopes: 'not_allowed' });
    case 'adult_only':
      return apiError(c, 403, 'adult_only');
    default:
      return c.json(result, 200);
  }
}

/**
 * Professional accounts, the user's side (spec 022 part a): the request of the professional side
 * (AC1, AC2) and, as a client, the code, the links, their scopes and their end (AC3, AC5–AC7, AC22).
 * Every route needs the current consent, which names the professionals (D8).
 */
export function professionalRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);

  const postProfessional = createRoute({
    method: 'post',
    path: '/me/professional',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: { body: { content: { 'application/json': { schema: ProfessionalRequestSchema } } } },
    responses: {
      200: {
        description: 'The request stored `pending`, to be checked by hand (AC1)',
        content: { 'application/json': { schema: ProfessionalResponseSchema } },
      },
      400: error('Invalid body, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      409: error('`professional_exists`: a request is pending, approved or suspended'),
    },
  });

  const getProfessionalRoute = createRoute({
    method: 'get',
    path: '/me/professional',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    responses: {
      200: {
        description: 'The professional side with its status and reason, or null (AC2)',
        content: { 'application/json': { schema: ProfessionalResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const postCode = createRoute({
    method: 'post',
    path: '/me/pro-links/codes',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    responses: {
      200: {
        description: 'A one-time code valid 24 hours, shown once; the previous one is void (AC3)',
        content: { 'application/json': { schema: ProLinkCodeResponseSchema } },
      },
      400: error('No profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required, or `adult_only`: a client under 18 (AC22)'),
    },
  });

  const getLinks = createRoute({
    method: 'get',
    path: '/me/pro-links',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    responses: {
      200: links('The pending and active links, the live code expiry and whether linking is open'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const acceptRoute = createRoute({
    method: 'post',
    path: '/me/pro-links/{id}/accept',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: {
      params: ProLinkIdParamSchema,
      body: { content: { 'application/json': { schema: ProLinkAcceptRequestSchema } } },
    },
    responses: {
      200: links('The link active with its scopes and consent (AC5)'),
      400: error('Invalid body, or a scope outside the professions'),
      401: error('Unauthenticated'),
      403: error('Consent required, or `adult_only` (AC22)'),
      404: error('No pending link of that id (expired, refused, or of a suspended professional)'),
      409: error(
        '`scope_taken`: another active link holds a scope; end it first (AC7). `consent_outdated`: an old consent text (an app older than the API)',
      ),
    },
  });

  const putLink = createRoute({
    method: 'put',
    path: '/me/pro-links/{id}',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: {
      params: ProLinkIdParamSchema,
      body: { content: { 'application/json': { schema: ProLinkScopeRequestSchema } } },
    },
    responses: {
      200: links('The scopes changed (AC6)'),
      400: error('Invalid body, or a scope outside the professions'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No active link of that id'),
      409: error('`scope_taken`: another active link holds a scope (AC7)'),
    },
  });

  const deleteLink = createRoute({
    method: 'delete',
    path: '/me/pro-links/{id}',
    tags: ['professional'],
    middleware: [auth, consent] as const,
    request: { params: ProLinkIdParamSchema },
    responses: {
      200: links('A pending link refused (deleted) or an active one ended (AC5, AC6)'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No open link of that id'),
    },
  });

  return createRouter()
    .openapi(postProfessional, async (c) => {
      const result = await requestProfessional(deps, c.var.user.userId, c.req.valid('json'));
      if (result === 'no_profile') {
        return apiError(c, 400, 'validation_error', { profile: 'required' });
      }
      if (result === 'exists') return apiError(c, 409, 'professional_exists');
      return c.json(result, 200);
    })
    .openapi(getProfessionalRoute, async (c) =>
      c.json(await getProfessional(deps, c.var.user.userId), 200),
    )
    .openapi(postCode, async (c) => {
      const result = await createLinkCode(deps, c.var.user.userId);
      if (result === 'no_profile') {
        return apiError(c, 400, 'validation_error', { profile: 'required' });
      }
      if (result === 'adult_only') return apiError(c, 403, 'adult_only');
      return c.json(result, 200);
    })
    .openapi(getLinks, async (c) => c.json(await listClientLinks(deps, c.var.user.userId), 200))
    .openapi(acceptRoute, async (c) => {
      const { id } = c.req.valid('param');
      const body = c.req.valid('json');
      if (body.consentVersion !== CONSENT_VERSION) return apiError(c, 409, 'consent_outdated');
      return linkChange(c, await acceptLink(deps, c.var.user.userId, id, body));
    })
    .openapi(putLink, async (c) => {
      const { id } = c.req.valid('param');
      const { scopes } = c.req.valid('json');
      return linkChange(c, await changeLinkScopes(deps, c.var.user.userId, id, scopes));
    })
    .openapi(deleteLink, async (c) => {
      const result = await endClientLink(deps, c.var.user.userId, c.req.valid('param').id);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      return c.json(result, 200);
    });
}
