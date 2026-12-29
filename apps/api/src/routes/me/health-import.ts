import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  HealthImportedDeleteQuerySchema,
  HealthImportedDeleteResponseSchema,
  HealthImportRequestSchema,
  HealthImportResponseSchema,
  HealthMetricsQuerySchema,
  HealthMetricsResponseSchema,
} from '@pt/contracts';
import { checkClientDates, checkHealthImport } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { deleteImportedHealth, getHealthMetrics, importHealth } from '../../services/health-import';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The health import (spec 027): sleep, weight and workouts read from Apple Health or Health Connect,
 * summarised on the device. Free (ADR 007); every route needs the current consent, which names them.
 */
export function healthImportRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);

  const postImport = createRoute({
    method: 'post',
    path: '/me/health/import',
    tags: ['health'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: HealthImportRequestSchema } } },
    },
    responses: {
      200: {
        description:
          'What was written, skipped and held, and the targets change when the latest weight moved',
        content: { 'application/json': { schema: HealthImportResponseSchema } },
      },
      400: error('Invalid or over-limit body, a day out of range, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Not invited, or consent required'),
    },
  });

  const getMetrics = createRoute({
    method: 'get',
    path: '/me/health/metrics',
    tags: ['health'],
    middleware: [auth, consent] as const,
    request: { query: HealthMetricsQuerySchema },
    responses: {
      200: {
        description: 'The nights, heart values and workout metrics read from the health app',
        content: { 'application/json': { schema: HealthMetricsResponseSchema } },
      },
      400: error('Invalid or too long range, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Not invited, or consent required'),
    },
  });

  const deleteImported = createRoute({
    method: 'delete',
    path: '/me/health/imported',
    tags: ['health'],
    middleware: [auth, consent] as const,
    request: { query: HealthImportedDeleteQuerySchema },
    responses: {
      200: {
        description: 'What was removed, and the targets change when the latest weight moved',
        content: { 'application/json': { schema: HealthImportedDeleteResponseSchema } },
      },
      400: error('Implausible day, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Not invited, or consent required'),
    },
  });

  return createRouter()
    .openapi(postImport, async (c) => {
      const body = c.req.valid('json');
      const invalid = checkHealthImport(body, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await importHealth(deps, c.var.user.userId, body);
      if (!result) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json(result, 200);
    })
    .openapi(getMetrics, async (c) => {
      const result = await getHealthMetrics(deps, c.var.user.userId, c.req.valid('query'));
      if (!result) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json(result, 200);
    })
    .openapi(deleteImported, async (c) => {
      const { today } = c.req.valid('query');
      const invalid = checkClientDates({ today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await deleteImportedHealth(deps, c.var.user.userId, today);
      if (!result) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json(result, 200);
    });
}
