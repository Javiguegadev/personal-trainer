import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  FoodLocaleQuerySchema,
  RecipeIdParamSchema,
  RecipeResponseSchema,
  RecipeUpsertRequestSchema,
} from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createCatalogCache } from '../../services/foods';
import { loadRecipe, saveRecipe } from '../../services/recipes';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});
const json = <T>(description: string, schema: T) => ({
  description,
  content: { 'application/json': { schema } },
});

/**
 * Recipes: foods of the user's own made of ingredients (spec 020). A recipe is deleted, listed and
 * searched as any own food (`DELETE /me/foods/:id`, `GET /me/foods`, `GET /foods/search`). Every route
 * needs the current consent: a recipe says what the user eats.
 */
export function recipeRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const getCatalog = createCatalogCache(deps.store, deps.now);

  const getRecipe = createRoute({
    method: 'get',
    path: '/me/recipes/{id}',
    tags: ['food-log'],
    middleware: [auth, consent] as const,
    request: { params: RecipeIdParamSchema, query: FoodLocaleQuerySchema },
    responses: {
      200: json(
        'The recipe, its ingredients and whether one changed (AC16, AC17)',
        RecipeResponseSchema,
      ),
      400: error('Invalid id'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('Not one of the user’s recipes'),
    },
  });

  const putRecipe = createRoute({
    method: 'put',
    path: '/me/recipes/{id}',
    tags: ['food-log'],
    middleware: [auth, consent] as const,
    request: {
      params: RecipeIdParamSchema,
      body: { content: { 'application/json': { schema: RecipeUpsertRequestSchema } } },
    },
    responses: {
      200: json('The stored recipe (idempotent, AC13)', RecipeResponseSchema),
      400: error(
        'Invalid body, values out of range (AC11), `recipe_in_recipe` or `food_limit_reached` (AC14)',
      ),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('An ingredient the user cannot read, or an id that is not one of their recipes'),
    },
  });

  return createRouter()
    .openapi(getRecipe, async (c) => {
      const { id } = c.req.valid('param');
      const { locale } = c.req.valid('query');
      const recipe = await loadRecipe(deps, await getCatalog(), c.var.user.userId, id, locale);
      if (!recipe) return apiError(c, 404, 'not_found', { id: 'not_found' });
      return c.json({ recipe }, 200);
    })
    .openapi(putRecipe, async (c) => {
      const { id } = c.req.valid('param');
      const body = c.req.valid('json');
      const result = await saveRecipe(deps, await getCatalog(), c.var.user.userId, id, body);
      switch (result.status) {
        case 'saved':
          return c.json({ recipe: result.recipe }, 200);
        case 'invalid':
          return apiError(c, 400, 'validation_error', result.fields);
        case 'recipe_in_recipe':
          return apiError(c, 400, 'recipe_in_recipe');
        case 'food_limit_reached':
          return apiError(c, 400, 'food_limit_reached');
        case 'not_found':
          return apiError(c, 404, 'not_found', result.fields);
      }
    });
}
