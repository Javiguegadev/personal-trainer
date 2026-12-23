import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  InsightTextsRequestSchema,
  InsightWeekParamSchema,
  WeeklyInsightsQuerySchema,
  WeeklyInsightsResponseSchema,
  WeeklyInsightsSchema,
} from '@pt/contracts';
import { checkClientDates, weekStartOf } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { getInsights, writeInsightTexts } from '../../services/insights';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/** The weekly insights (spec 035): the facts are free, their AI text is premium. */
export function insightRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);

  const getRoute = createRoute({
    method: 'get',
    path: '/me/insights',
    tags: ['insights'],
    middleware: [auth, consent] as const,
    request: { query: WeeklyInsightsQuerySchema },
    responses: {
      200: {
        description:
          'The facts of the last complete week (stored on their first read) and the weeks before; null without a review',
        content: { 'application/json': { schema: WeeklyInsightsResponseSchema } },
      },
      400: error('A `today` far from the server date'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
    },
  });

  const postTexts = createRoute({
    method: 'post',
    path: '/me/insights/{weekStart}/texts',
    tags: ['insights'],
    middleware: [auth, consent] as const,
    request: {
      params: InsightWeekParamSchema,
      body: { content: { 'application/json': { schema: InsightTextsRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The insights with their AI text, or without it when the AI fails (AC8)',
        content: { 'application/json': { schema: WeeklyInsightsSchema } },
      },
      400: error('Invalid body, or a `weekStart` that is not a Monday'),
      401: error('Unauthenticated'),
      403: error('`not_entitled` (not on the plan), or no consent'),
      404: error('Not the latest insights of the user, or none to show (AC12)'),
      429: error("`ai_cap_reached`: the day's calls are used up"),
    },
  });

  return createRouter()
    .openapi(getRoute, async (c) => {
      const { today } = c.req.valid('query');
      const invalid = checkClientDates({ today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      return c.json(await getInsights(deps, c.var.user, today), 200);
    })
    .openapi(postTexts, async (c) => {
      const { weekStart } = c.req.valid('param');
      if (weekStartOf(weekStart) !== weekStart) {
        return apiError(c, 400, 'validation_error', { weekStart: 'not_monday' });
      }
      const result = await writeInsightTexts(deps, c.var.user, weekStart, c.req.valid('json'));
      if (result === 'not_entitled') return apiError(c, 403, 'not_entitled');
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      if (result === 'cap_reached') return apiError(c, 429, 'ai_cap_reached');
      return c.json(result, 200);
    });
}
