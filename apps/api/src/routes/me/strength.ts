import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  StrengthComparisonRequestSchema,
  StrengthComparisonSchema,
  StrengthStandingQuerySchema,
  StrengthStandingResponseSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { loadStrengthStanding, saveStrengthComparison } from '../../services/strength';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The strength standing (spec 024): the user's percentile and leagues, and the comparison setting.
 * Both need the current consent: the best marks and the body weight are health data (AC14). Only the
 * user's own values and aggregate tables ever leave the API.
 */
export function strengthRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required') };

  const getStanding = createRoute({
    tags: ['strength'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/strength/standing',
    request: { query: StrengthStandingQuerySchema },
    responses: {
      200: {
        description:
          'The status, each weight lift with its ratio, percentile, league and blended table, and "Tu liga"',
        content: { 'application/json': { schema: StrengthStandingResponseSchema } },
      },
      400: error('A device day far from the server clock, or no profile yet'),
      ...denied,
    },
  });

  const putComparison = createRoute({
    tags: ['strength'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/strength/comparison',
    request: {
      body: { content: { 'application/json': { schema: StrengthComparisonRequestSchema } } },
    },
    responses: {
      200: {
        description: '"Comparaciones con otros usuarios" and the group, as stored (AC13, D5)',
        content: { 'application/json': { schema: StrengthComparisonSchema } },
      },
      400: error('A group from a user whose sex is not `other`, or no profile yet'),
      ...denied,
    },
  });

  return createRouter()
    .openapi(getStanding, async (c) => {
      const { locale, today } = c.req.valid('query');
      const invalid = checkClientDates({ today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const standing = await loadStrengthStanding(deps, c.var.user.userId, today, locale);
      if (!standing) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json(standing, 200);
    })
    .openapi(putComparison, async (c) => {
      const result = await saveStrengthComparison(deps, c.var.user.userId, c.req.valid('json'));
      if (result === 'no_profile') {
        return apiError(c, 400, 'validation_error', { profile: 'required' });
      }
      if (result === 'group_not_allowed') {
        return apiError(c, 400, 'validation_error', { group: 'not_allowed' });
      }
      return c.json(result, 200);
    });
}
