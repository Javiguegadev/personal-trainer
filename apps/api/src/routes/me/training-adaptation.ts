import { createRoute } from '@hono/zod-openapi';
import {
  AdaptationDecisionRequestSchema,
  AdaptationDecisionResponseSchema,
  AdaptationExplainRequestSchema,
  AdaptationWeekParamSchema,
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  TrainingAdaptationQuerySchema,
  TrainingAdaptationResponseSchema,
} from '@pt/contracts';
import { checkClientDates, weekStartOf } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter, errorBody } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createExerciseCatalogCache } from '../../services/training';
import { createTrainingAdaptation } from '../../services/training-adaptation';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

const FORBIDDEN = error(
  '`not_entitled` (not on the plan), `programs_unavailable` (AC15), or no consent',
);

/**
 * Adaptive training (spec 031): the weekly proposal, the job that explains it (spec 028) and the user's
 * decision with its undo. The decision needs a connection in the app (AC16): it writes the routine here.
 */
export function trainingAdaptationRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const adaptation = createTrainingAdaptation(deps, {
    getExerciseCatalog: createExerciseCatalogCache(deps.store, deps.now),
  });

  const get = createRoute({
    method: 'get',
    path: '/me/training-adaptation',
    tags: ['training'],
    middleware: [auth, consent] as const,
    request: { query: TrainingAdaptationQuerySchema },
    responses: {
      200: {
        description:
          'The proposal of the last complete week (stored on its first read; null without enough sessions), the lighter week in course, and whether a professional manages the routine',
        content: { 'application/json': { schema: TrainingAdaptationResponseSchema } },
      },
      400: error('A `today` far from the server date'),
      401: error('Unauthenticated'),
      403: FORBIDDEN,
    },
  });

  const explain = createRoute({
    method: 'post',
    path: '/me/training-adaptation/{weekStart}/explain',
    tags: ['training'],
    middleware: [auth, consent] as const,
    request: {
      params: AdaptationWeekParamSchema,
      body: { content: { 'application/json': { schema: AdaptationExplainRequestSchema } } },
    },
    responses: {
      202: {
        description: "The week's job, started now or before (AC7: one a week)",
        content: { 'application/json': { schema: AiJobStartResponseSchema } },
      },
      400: error('Invalid body or a `weekStart` that is not a Monday'),
      401: error('Unauthenticated'),
      403: FORBIDDEN,
      404: error('No open proposal of that week'),
      409: {
        description: '`job_running`, with the running job (spec 028 AC2)',
        content: { 'application/json': { schema: AiJobRunningResponseSchema } },
      },
      429: error("`ai_cap_reached`: the day's explanations are used up"),
    },
  });

  const decide = createRoute({
    method: 'post',
    path: '/me/training-adaptation/{weekStart}/decision',
    tags: ['training'],
    middleware: [auth, consent] as const,
    request: {
      params: AdaptationWeekParamSchema,
      body: { content: { 'application/json': { schema: AdaptationDecisionRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The decided proposal, the routine and the lighter week as they are now',
        content: { 'application/json': { schema: AdaptationDecisionResponseSchema } },
      },
      400: error('Invalid body, a `today` far from the server date or a `weekStart` not a Monday'),
      401: error('Unauthenticated'),
      403: FORBIDDEN,
      404: error('No proposal of that week'),
      409: error(
        '`adaptation_decided`: decided already; `adaptation_stale`: a newer proposal, or the routine changed',
      ),
    },
  });

  const undo = createRoute({
    method: 'delete',
    path: '/me/training-adaptation/{weekStart}/decision',
    tags: ['training'],
    middleware: [auth, consent] as const,
    request: { params: AdaptationWeekParamSchema },
    responses: {
      200: {
        description: 'The proposal open again and the routine as it was (AC13)',
        content: { 'application/json': { schema: AdaptationDecisionResponseSchema } },
      },
      400: error('A `weekStart` that is not a Monday'),
      401: error('Unauthenticated'),
      403: FORBIDDEN,
      404: error('No proposal of that week'),
      409: error('`adaptation_stale`: not decided, not the latest, or the routine changed since'),
    },
  });

  const notMonday = (weekStart: string) => weekStartOf(weekStart) !== weekStart;
  const NOT_MONDAY = { weekStart: 'not_monday' };

  return createRouter()
    .openapi(get, async (c) => {
      const { today } = c.req.valid('query');
      const invalid = checkClientDates({ today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await adaptation.get(c.var.user, today);
      return typeof result === 'string' ? apiError(c, 403, result) : c.json(result, 200);
    })
    .openapi(explain, async (c) => {
      const { weekStart } = c.req.valid('param');
      if (notMonday(weekStart)) return apiError(c, 400, 'validation_error', NOT_MONDAY);
      const result = await adaptation.explain(c.var.user, weekStart, c.req.valid('json'));
      switch (result.status) {
        case 'started':
          return c.json({ job: result.job }, 202);
        case 'not_entitled':
        case 'programs_unavailable':
          return apiError(c, 403, result.status);
        case 'not_found':
          return apiError(c, 404, 'not_found');
        case 'job_running':
          return c.json(
            { ...errorBody('job_running'), code: 'job_running' as const, job: result.job },
            409,
          );
        case 'cap_reached':
          return apiError(c, 429, 'ai_cap_reached');
      }
    })
    .openapi(decide, async (c) => {
      const { weekStart } = c.req.valid('param');
      const body = c.req.valid('json');
      if (notMonday(weekStart)) return apiError(c, 400, 'validation_error', NOT_MONDAY);
      const invalid = checkClientDates({ today: body.today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await adaptation.decide(c.var.user, weekStart, body);
      if (typeof result !== 'string') return c.json(result, 200);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      if (result === 'decided') return apiError(c, 409, 'adaptation_decided');
      if (result === 'stale') return apiError(c, 409, 'adaptation_stale');
      return apiError(c, 403, result);
    })
    .openapi(undo, async (c) => {
      const { weekStart } = c.req.valid('param');
      if (notMonday(weekStart)) return apiError(c, 400, 'validation_error', NOT_MONDAY);
      const result = await adaptation.undo(c.var.user, weekStart);
      if (typeof result !== 'string') return c.json(result, 200);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      if (result === 'decided' || result === 'stale') return apiError(c, 409, 'adaptation_stale');
      return apiError(c, 403, result);
    });
}
