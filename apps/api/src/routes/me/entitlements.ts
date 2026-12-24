import { createRoute } from '@hono/zod-openapi';
import { ApiErrorSchema, EntitlementsResponseSchema } from '@pt/contracts';
import type { Deps } from '../../deps';
import { createRouter } from '../../http';
import { requireAuth } from '../../middleware/auth';
import { entitlementsView } from '../../services/entitlements';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * What the user's plan allows today (spec 028 AC10). No consent needed: it holds no health data, and
 * the app reads it on open, before onboarding too.
 */
export function entitlementsRoutes(deps: Deps) {
  const auth = requireAuth(deps);

  const getEntitlements = createRoute({
    tags: ['entitlements'],
    middleware: [auth] as const,
    method: 'get',
    path: '/me/entitlements',
    responses: {
      200: {
        description: 'The plan, whether premium is on, each capped feature today, the menu mode',
        content: { 'application/json': { schema: EntitlementsResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('`not_invited` or `invite_removed`: the closed beta (spec 018 AC7)'),
    },
  });

  return createRouter().openapi(getEntitlements, async (c) =>
    c.json(await entitlementsView(deps, c.var.user), 200),
  );
}
