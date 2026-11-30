import { createRoute } from '@hono/zod-openapi';
import { ApiErrorSchema, MeResponseSchema, SoftStopLiftRequestSchema } from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { liftSoftStop } from '../../services/safety';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The way out of the numbers-hidden mode (spec 017). It changes health data, so it needs the current
 * consent; the app never queues it (AC5).
 */
export function safetyRoutes(deps: Deps) {
  const auth = requireAuth(deps.verifyToken);
  const consent = requireConsent(deps.store);

  const postLift = createRoute({
    method: 'post',
    path: '/me/safety/soft-stop/lift',
    tags: ['me'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: SoftStopLiftRequestSchema } } },
    },
    responses: {
      200: {
        description: '`ed_soft_stop` lifted: the profile evaluated again (maintenance, no deficit)',
        content: { 'application/json': { schema: MeResponseSchema } },
      },
      400: error('Invalid body, a `today` far from the server date, or no profile'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      409: error(
        '`soft_stop_locked`: no flag, the undo closed or used, or the 7 days not reached yet',
      ),
    },
  });

  return createRouter().openapi(postLift, async (c) => {
    const body = c.req.valid('json');
    const invalid = checkClientDates({ today: body.today }, deps.now());
    if (invalid) return apiError(c, 400, 'validation_error', invalid);
    const result = await liftSoftStop(deps, c.var.user.userId, body);
    if (result === 'no_profile') {
      return apiError(c, 400, 'validation_error', { profile: 'required' });
    }
    if (result === 'locked') return apiError(c, 409, 'soft_stop_locked');
    return c.json(result, 200);
  });
}
