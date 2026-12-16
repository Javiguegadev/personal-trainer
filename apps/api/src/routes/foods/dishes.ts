import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  DishIdParamSchema,
  DishListQuerySchema,
  DishListResponseSchema,
  DishWithRatingResponseSchema,
} from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { dishRating } from '../../services/community';
import { createDishCache, listDishes, toDish } from '../../services/dishes';
import { createCatalogCache } from '../../services/foods';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});
const json = <T>(description: string, schema: T) => ({
  description,
  content: { 'application/json': { schema } },
});

/**
 * The dish catalog (spec 025 part a): our own dishes, each with its variants by goal as catalog foods.
 * The device keeps the list to build a plan offline (part b); a dish's screen reads one (AC3). Every
 * route needs the current consent, as the food search.
 */
export function dishRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const getCatalog = createCatalogCache(deps.store, deps.now);
  const getDishes = createDishCache(deps.store, deps.now);

  const list = createRoute({
    method: 'get',
    path: '/dishes',
    tags: ['foods'],
    middleware: [auth, consent] as const,
    request: { query: DishListQuerySchema },
    responses: {
      200: json('Every dish with its variants and a version (AC1, AC5)', DishListResponseSchema),
      400: error('Invalid locale'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const get = createRoute({
    method: 'get',
    path: '/dishes/{id}',
    tags: ['foods'],
    middleware: [auth, consent] as const,
    request: { params: DishIdParamSchema, query: DishListQuerySchema },
    responses: {
      200: json(
        'The dish, its variants, ingredients and steps (AC3), its stars and saves (spec 026 D8)',
        DishWithRatingResponseSchema,
      ),
      400: error('Invalid id or locale'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No dish with that id'),
    },
  });

  return createRouter()
    .openapi(list, async (c) => {
      const { locale } = c.req.valid('query');
      const [dishes, foods] = await Promise.all([getDishes(), getCatalog()]);
      return c.json(listDishes(dishes, foods, locale), 200);
    })
    .openapi(get, async (c) => {
      const { id } = c.req.valid('param');
      const { locale } = c.req.valid('query');
      const [dishes, foods] = await Promise.all([getDishes(), getCatalog()]);
      const stored = dishes.byId.get(id);
      const dish = stored ? toDish(stored, foods, locale) : null;
      if (!stored || !dish) return apiError(c, 404, 'not_found', { id: 'not_found' });
      const { rating, saveCount } = await dishRating(deps, c.var.user.userId, stored);
      return c.json({ dish, rating, saveCount }, 200);
    });
}
