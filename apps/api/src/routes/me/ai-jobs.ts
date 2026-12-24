import { createRoute } from '@hono/zod-openapi';
import {
  AiJobListQuerySchema,
  AiJobListResponseSchema,
  AiJobParamsSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
} from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { cancelAiJob, getAiJob, listUnseenAiJobs } from '../../services/ai-jobs';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The AI jobs of the user (spec 028, ADR 009): read while the app waits, listed when they finished
 * unseen, marked seen and cancelled. The routes that start them belong to each premium feature. A job
 * holds health data, so every route needs the current consent.
 */
export function aiJobRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required, or not invited') };

  const getJob = createRoute({
    tags: ['ai-jobs'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/ai-jobs/{id}',
    request: { params: AiJobParamsSchema },
    responses: {
      200: {
        description: 'The job: status, step, result or failure (AC3)',
        content: { 'application/json': { schema: AiJobStartResponseSchema } },
      },
      404: error('No such job of the user'),
      ...denied,
    },
  });

  const listUnseen = createRoute({
    tags: ['ai-jobs'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/ai-jobs',
    request: { query: AiJobListQuerySchema },
    responses: {
      200: {
        description: 'The jobs that finished in the last 24 h and were not seen (AC4)',
        content: { 'application/json': { schema: AiJobListResponseSchema } },
      },
      400: error('`unseen=true` is required'),
      ...denied,
    },
  });

  const markSeen = createRoute({
    tags: ['ai-jobs'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/ai-jobs/{id}/seen',
    request: { params: AiJobParamsSchema },
    responses: {
      204: { description: 'Marked seen (AC4)' },
      404: error('No such job of the user'),
      ...denied,
    },
  });

  const cancel = createRoute({
    tags: ['ai-jobs'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/ai-jobs/{id}/cancel',
    request: { params: AiJobParamsSchema },
    responses: {
      200: {
        description: 'The job, cancelled (AC5)',
        content: { 'application/json': { schema: AiJobStartResponseSchema } },
      },
      404: error('No such job of the user'),
      409: error('`job_finished`: the job already ended'),
      ...denied,
    },
  });

  return createRouter()
    .openapi(getJob, async (c) => {
      const { id } = c.req.valid('param');
      const job = await getAiJob(deps, c.var.user.userId, id);
      if (!job) return apiError(c, 404, 'not_found');
      return c.json({ job }, 200);
    })
    .openapi(listUnseen, async (c) => {
      c.req.valid('query');
      return c.json({ jobs: await listUnseenAiJobs(deps, c.var.user.userId) }, 200);
    })
    .openapi(markSeen, async (c) => {
      const { id } = c.req.valid('param');
      const found = await deps.store.markAiJobSeen(c.var.user.userId, id, deps.now());
      if (!found) return apiError(c, 404, 'not_found');
      return c.body(null, 204);
    })
    .openapi(cancel, async (c) => {
      const { id } = c.req.valid('param');
      const result = await cancelAiJob(deps, c.var.user.userId, id);
      if (result === 'not_found') return apiError(c, 404, 'not_found');
      if (result === 'job_finished') return apiError(c, 409, 'job_finished');
      return c.json(result, 200);
    });
}
