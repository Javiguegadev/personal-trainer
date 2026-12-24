import { createRoute } from '@hono/zod-openapi';
import {
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  MealPlanAiRequestSchema,
  MealPlanAiSafetyResponseSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter, errorBody } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createDishCache } from '../../services/dishes';
import { createCatalogCache } from '../../services/foods';
import { createMealPlanAi } from '../../services/meal-plan-ai';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The AI meal plan (spec 025 part c): starts a `meal_plan` job (spec 028, ADR 009) and answers 202 with
 * it; the app polls `GET /me/ai-jobs/{id}` and shows its result, or the free plan when it fails (AC12).
 * Nothing is written here: "Añadir al plan" is the planner's write (spec 013).
 */
export function mealPlanRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const startMealPlanAi = createMealPlanAi(deps, {
    getFoodCatalog: createCatalogCache(deps.store, deps.now),
    getDishes: createDishCache(deps.store, deps.now),
  });

  const start = createRoute({
    method: 'post',
    path: '/me/meal-plans/ai',
    tags: ['meal-plans'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: MealPlanAiRequestSchema } } },
    },
    responses: {
      202: {
        description: 'The job, started now or by an earlier try with the same request id (AC10)',
        content: { 'application/json': { schema: AiJobStartResponseSchema } },
      },
      200: {
        description: 'The preference has a safety term: the fixed reply, no job (spec 021 D8)',
        content: { 'application/json': { schema: MealPlanAiSafetyResponseSchema } },
      },
      400: error('Invalid body, or a day out of the plan horizon from `localDate`'),
      401: error('Unauthenticated'),
      403: error(
        '`not_entitled` (no AI menu on the plan), `menus_unavailable` (AC14, AC15), or no consent',
      ),
      409: {
        description: '`job_running`, with the running job: the app follows it (spec 028 AC2)',
        content: { 'application/json': { schema: AiJobRunningResponseSchema } },
      },
      429: error('`ai_cap_reached`: the daily AI menus are used up (AC12)'),
    },
  });

  return createRouter().openapi(start, async (c) => {
    const request = c.req.valid('json');
    if (checkClientDates({ today: request.localDate }, deps.now())) {
      return apiError(c, 400, 'validation_error', { localDate: 'implausible' });
    }
    const result = await startMealPlanAi(c.var.user, request);
    switch (result.status) {
      case 'started':
        return c.json({ job: result.job }, 202);
      case 'safety':
        return c.json(result.response, 200);
      case 'invalid_days':
        return apiError(c, 400, 'validation_error', { days: 'out_of_range' });
      case 'not_entitled':
        return apiError(c, 403, 'not_entitled');
      case 'menus_unavailable':
        return apiError(c, 403, 'menus_unavailable');
      case 'job_running':
        return c.json(
          { ...errorBody('job_running'), code: 'job_running' as const, job: result.job },
          409,
        );
      case 'cap_reached':
        return apiError(c, 429, 'ai_cap_reached');
    }
  });
}
