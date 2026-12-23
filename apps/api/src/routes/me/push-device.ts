import { createRoute } from '@hono/zod-openapi';
import { ApiErrorSchema, PushDeviceDeleteSchema, PushDevicePutSchema } from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * This phone's registration for the pushed notices (spec 034 AC9), by its Expo token. The token is a
 * credential: no route returns it.
 */
export function pushDeviceRoutes(deps: Deps) {
  const auth = requireAuth(deps);

  const save = createRoute({
    method: 'put',
    path: '/me/push-device',
    tags: ['notifications'],
    middleware: [auth, requireConsent(deps.store)] as const,
    request: { body: { content: { 'application/json': { schema: PushDevicePutSchema } } } },
    responses: {
      204: { description: 'Created or refreshed; a token of another account moves to this one' },
      400: error('Invalid body, no kind on, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  // Without the consent check: turning the notices off must always work.
  const remove = createRoute({
    method: 'delete',
    path: '/me/push-device',
    tags: ['notifications'],
    middleware: [auth] as const,
    request: { body: { content: { 'application/json': { schema: PushDeviceDeleteSchema } } } },
    responses: {
      204: { description: 'This account no longer gets notices on that device' },
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error('`not_invited` or `invite_removed`: the closed beta (spec 018 AC7)'),
    },
  });

  return createRouter()
    .openapi(save, async (c) => {
      const stored = await deps.store.savePushDevice(
        c.var.user.userId,
        c.req.valid('json'),
        deps.now(),
      );
      if (!stored) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.body(null, 204);
    })
    .openapi(remove, async (c) => {
      await deps.store.deletePushDevice(c.var.user.userId, c.req.valid('json').token);
      return c.body(null, 204);
    });
}
