import { createRoute } from '@hono/zod-openapi';
import {
  AliasRequestSchema,
  AliasResponseSchema,
  ApiErrorSchema,
  CommunityIdParamSchema,
  CommunityListQuerySchema,
  CommunityListResponseSchema,
  CommunityRecipeQuerySchema,
  CommunityRecipeResponseSchema,
  CopyRecipeRequestSchema,
  DishIdParamSchema,
  OwnRecipeResponseSchema,
  PublicationRequestSchema,
  PublicationResponseSchema,
  RatingRequestSchema,
  RatingResponseSchema,
  RecipeIdParamSchema,
  ReportRequestSchema,
} from '@pt/contracts';
import type { Context } from 'hono';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import {
  changeAlias,
  copyRecipe,
  listCommunity,
  loadAlias,
  loadCommunityRecipe,
  publishRecipe,
  rateDish,
  rateRecipe,
  reportRecipe,
  withdrawRecipe,
  type RatingResult,
} from '../../services/community';
import { createDishCache } from '../../services/dishes';
import { createCatalogCache } from '../../services/foods';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});
const json = <T>(description: string, schema: T) => ({
  description,
  content: { 'application/json': { schema } },
});
const body = <T>(schema: T) => ({
  body: { content: { 'application/json': { schema } }, required: true },
});

const ratingResponses = {
  200: json('The user’s stars and the aggregate (AC9)', RatingResponseSchema),
  400: error('Invalid stars, or `own_recipe`'),
  401: error('Unauthenticated'),
  403: error('Consent required'),
  404: error('No visible recipe or dish with that id'),
  429: error('`daily_limit`: 200 ratings a day'),
};

/** A rating's answer (AC9). */
function answerRating(c: Context, result: RatingResult) {
  switch (result.status) {
    case 'rated':
      return c.json({ rating: result.rating }, 200);
    case 'not_found':
      return apiError(c, 404, 'not_found', { id: 'not_found' });
    case 'own_recipe':
      return apiError(c, 400, 'own_recipe');
    case 'daily_limit':
      return apiError(c, 429, 'daily_limit');
  }
}

/**
 * Community recipes (spec 026): the alias, a recipe's publication, the list and screen of community
 * recipes and dishes, stars, reports and copies. Signed-in users only, with the current consent: the
 * list reads the user's allergies. No response names an author but by alias (AC15).
 */
export function communityRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const getCatalog = createCatalogCache(deps.store, deps.now);
  const getDishes = createDishCache(deps.store, deps.now);

  const getAlias = createRoute({
    method: 'get',
    path: '/me/alias',
    tags: ['community'],
    middleware: [auth, consent] as const,
    responses: {
      200: json('The alias and when it can change again (D3)', AliasResponseSchema),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const putAlias = createRoute({
    method: 'put',
    path: '/me/alias',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: body(AliasRequestSchema),
    responses: {
      200: json('The alias saved (AC1)', AliasResponseSchema),
      400: error('Invalid alias, or `text_rejected` with the problem in `fields.alias` (AC2)'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      409: error('`alias_taken` (AC2) or `alias_change_too_soon` (once every 30 days)'),
    },
  });

  const putPublication = createRoute({
    method: 'put',
    path: '/me/recipes/{id}/publication',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: RecipeIdParamSchema, ...body(PublicationRequestSchema) },
    responses: {
      200: json('The publication (AC1, AC4)', PublicationResponseSchema),
      400: error('Invalid body, `text_rejected` (AC2) or `diet_mismatch`'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('Not one of the user’s recipes'),
      409: error('`alias_required` or `not_publishable` with the reason in `fields.recipe` (D13)'),
      429: error('`daily_limit`: 10 publications a day'),
    },
  });

  const deletePublication = createRoute({
    method: 'delete',
    path: '/me/recipes/{id}/publication',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: RecipeIdParamSchema },
    responses: {
      200: json('Withdrawn at once (AC3)', PublicationResponseSchema),
      400: error('Invalid id'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No publication of the user’s to withdraw'),
    },
  });

  const list = createRoute({
    method: 'get',
    path: '/community/recipes',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { query: CommunityListQuerySchema },
    responses: {
      200: json('A page of cards and the count (AC5–AC7)', CommunityListResponseSchema),
      400: error('Invalid filters'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const get = createRoute({
    method: 'get',
    path: '/community/recipes/{id}',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: CommunityIdParamSchema, query: CommunityRecipeQuerySchema },
    responses: {
      200: json('The recipe in full (AC8)', CommunityRecipeResponseSchema),
      400: error('Invalid id or locale'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('Not published, or in review or removed for others (AC12)'),
    },
  });

  const putRecipeRating = createRoute({
    method: 'put',
    path: '/community/recipes/{id}/rating',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: CommunityIdParamSchema, ...body(RatingRequestSchema) },
    responses: ratingResponses,
  });
  const deleteRecipeRating = createRoute({
    method: 'delete',
    path: '/community/recipes/{id}/rating',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: CommunityIdParamSchema },
    responses: ratingResponses,
  });
  const putDishRating = createRoute({
    method: 'put',
    path: '/dishes/{id}/rating',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: DishIdParamSchema, ...body(RatingRequestSchema) },
    responses: ratingResponses,
  });
  const deleteDishRating = createRoute({
    method: 'delete',
    path: '/dishes/{id}/rating',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: DishIdParamSchema },
    responses: ratingResponses,
  });

  const report = createRoute({
    method: 'post',
    path: '/community/recipes/{id}/reports',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: CommunityIdParamSchema, ...body(ReportRequestSchema) },
    responses: {
      201: { description: 'Reported; nothing says whether it went to review (D12)' },
      400: error('Invalid body, or `own_recipe`'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No visible recipe with that id'),
      409: error('`already_reported` (AC11)'),
      429: error('`daily_limit`: 10 reports a day'),
    },
  });

  const copy = createRoute({
    method: 'post',
    path: '/community/recipes/{id}/copy',
    tags: ['community'],
    middleware: [auth, consent] as const,
    request: { params: CommunityIdParamSchema, ...body(CopyRecipeRequestSchema) },
    responses: {
      200: json('The copy among the user’s recipes (D6, D11)', OwnRecipeResponseSchema),
      400: error('Invalid body, `food_limit_reached`, or a copy that cannot be computed'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      404: error('No visible recipe with that id, or `newId` is another food'),
    },
  });

  return createRouter()
    .openapi(getAlias, async (c) => c.json(await loadAlias(deps, c.var.user.userId), 200))
    .openapi(putAlias, async (c) => {
      const { alias } = c.req.valid('json');
      const result = await changeAlias(deps, c.var.user.userId, alias);
      switch (result.status) {
        case 'saved':
          return c.json(result.alias, 200);
        case 'text_rejected':
          return apiError(c, 400, 'text_rejected', result.fields);
        case 'alias_taken':
          return apiError(c, 409, 'alias_taken', { alias: 'taken' });
        case 'alias_change_too_soon':
          return apiError(c, 409, 'alias_change_too_soon');
      }
    })
    .openapi(putPublication, async (c) => {
      const { id } = c.req.valid('param');
      const request = c.req.valid('json');
      const result = await publishRecipe(deps, await getCatalog(), c.var.user.userId, id, request);
      switch (result.status) {
        case 'published':
          return c.json({ publication: result.publication }, 200);
        case 'not_found':
          return apiError(c, 404, 'not_found', { id: 'not_found' });
        case 'alias_required':
          return apiError(c, 409, 'alias_required');
        case 'not_publishable':
          return apiError(c, 409, 'not_publishable', { recipe: result.reason });
        case 'text_rejected':
          return apiError(c, 400, 'text_rejected', result.fields);
        case 'diet_mismatch':
          return apiError(c, 400, 'diet_mismatch', { declaredDiet: 'diet_mismatch' });
        case 'daily_limit':
          return apiError(c, 429, 'daily_limit');
      }
    })
    .openapi(deletePublication, async (c) => {
      const { id } = c.req.valid('param');
      if (!(await withdrawRecipe(deps, c.var.user.userId, id))) {
        return apiError(c, 404, 'not_found', { id: 'not_found' });
      }
      return c.json({ publication: null }, 200);
    })
    .openapi(list, async (c) => {
      const query = c.req.valid('query');
      const [catalog, dishes] = await Promise.all([getCatalog(), getDishes()]);
      return c.json(await listCommunity(deps, { catalog, dishes }, c.var.user.userId, query), 200);
    })
    .openapi(get, async (c) => {
      const { id } = c.req.valid('param');
      const { locale } = c.req.valid('query');
      const recipe = await loadCommunityRecipe(
        deps,
        await getCatalog(),
        c.var.user.userId,
        id,
        locale,
      );
      if (!recipe) return apiError(c, 404, 'not_found', { id: 'not_found' });
      return c.json({ recipe }, 200);
    })
    .openapi(putRecipeRating, async (c) => {
      const { id } = c.req.valid('param');
      const { stars } = c.req.valid('json');
      return answerRating(c, await rateRecipe(deps, c.var.user.userId, id, stars));
    })
    .openapi(deleteRecipeRating, async (c) => {
      const { id } = c.req.valid('param');
      return answerRating(c, await rateRecipe(deps, c.var.user.userId, id, null));
    })
    .openapi(putDishRating, async (c) => {
      const { id } = c.req.valid('param');
      const { stars } = c.req.valid('json');
      return answerRating(c, await rateDish(deps, await getDishes(), c.var.user.userId, id, stars));
    })
    .openapi(deleteDishRating, async (c) => {
      const { id } = c.req.valid('param');
      return answerRating(c, await rateDish(deps, await getDishes(), c.var.user.userId, id, null));
    })
    .openapi(report, async (c) => {
      const { id } = c.req.valid('param');
      const request = c.req.valid('json');
      switch (await reportRecipe(deps, c.var.user.userId, id, request)) {
        case 'added':
          return c.body(null, 201);
        case 'not_found':
          return apiError(c, 404, 'not_found', { id: 'not_found' });
        case 'own_recipe':
          return apiError(c, 400, 'own_recipe');
        case 'duplicate':
          return apiError(c, 409, 'already_reported');
        case 'daily_limit':
          return apiError(c, 429, 'daily_limit');
      }
    })
    .openapi(copy, async (c) => {
      const { id } = c.req.valid('param');
      const { newId, locale } = c.req.valid('json');
      const result = await copyRecipe(
        deps,
        await getCatalog(),
        c.var.user.userId,
        id,
        newId,
        locale,
      );
      switch (result.status) {
        case 'copied':
          return c.json(result.response, 200);
        case 'not_found':
          return apiError(c, 404, 'not_found', result.fields);
        case 'invalid':
          return apiError(c, 400, 'validation_error', result.fields);
        case 'food_limit_reached':
          return apiError(c, 400, 'food_limit_reached');
      }
    });
}
