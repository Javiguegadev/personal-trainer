import { createRoute } from '@hono/zod-openapi';
import { ApiErrorSchema, AppleAuthorizationRequestSchema } from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth } from '../../middleware/auth';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * `POST /me/apple/authorization` (spec 018 AC11): right after a Sign in with Apple the iOS app sends
 * Apple's one-time authorization code; the API exchanges it for a refresh token and keeps it, server
 * side only, to revoke it when the account is deleted. No consent needed: it comes before onboarding.
 */
export function appleRoutes(deps: Deps) {
  const auth = requireAuth(deps);

  const authorization = createRoute({
    method: 'post',
    path: '/me/apple/authorization',
    tags: ['me'],
    middleware: [auth] as const,
    request: {
      body: { content: { 'application/json': { schema: AppleAuthorizationRequestSchema } } },
    },
    responses: {
      204: { description: 'The refresh token is stored (never returned)' },
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error('`not_invited` or `invite_removed`: the closed beta (spec 018 AC7)'),
      502: error(
        '`apple_unavailable`: Apple refused the code or did not answer; the sign-in already succeeded',
      ),
    },
  });

  return createRouter().openapi(authorization, async (c) => {
    const { authorizationCode } = c.req.valid('json');
    if (!deps.apple) return apiError(c, 502, 'apple_unavailable');
    const refreshToken = await deps.apple.exchange(authorizationCode);
    if (!refreshToken) return apiError(c, 502, 'apple_unavailable');
    await deps.store.saveAppleToken(c.var.user.userId, refreshToken, deps.now());
    return c.body(null, 204);
  });
}
