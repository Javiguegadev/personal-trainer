import { createRoute, z } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  MemoryDecisionSchema,
  MemoryListQuerySchema,
  MemoryListResponseSchema,
  MemoryPatternDecisionSchema,
  MemoryProposeRequestSchema,
  MemoryProposeResponseSchema,
  MemorySaveResponseSchema,
  MemorySettingsSchema,
  MemoryUpdateSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createCatalogCache } from '../../services/foods';
import { createMemoryService } from '../../services/memory';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});
const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const IdParamSchema = z.object({ id: z.uuid() });

const saved = { description: 'The memory; null once dismissed', ...json(MemorySaveResponseSchema) };
const writeErrors = {
  400: error('Invalid body, or `memory_not_allowed` with the reason in `fields.text` (AC10)'),
  404: error('No such memory or pattern'),
};
const limit = { 409: error('`memory_limit`: 30 active memories (AC11)') };

/**
 * The AI's memory (spec 032): what it proposes to remember, what the user confirmed and the switch.
 * Every route needs the current consent (AC19).
 */
export function memoryRoutes(deps: Deps) {
  const service = createMemoryService(deps, createCatalogCache(deps.store, deps.now));
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required') };
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);

  const list = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/memories',
    request: { query: MemoryListQuerySchema },
    responses: {
      200: {
        description: 'The switch, the proposals, the patterns of the logs and the active memories',
        ...json(MemoryListResponseSchema),
      },
      400: error('`today` out of range, or an unknown time zone'),
      ...denied,
    },
  });

  const propose = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/memories/propose',
    request: { body: json(MemoryProposeRequestSchema) },
    responses: {
      200: {
        description: 'At most two proposals or pointers; empty on any refusal or failure (AC2)',
        ...json(MemoryProposeResponseSchema),
      },
      400: error('Invalid body'),
      ...denied,
    },
  });

  const decidePattern = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/memories/patterns/decision',
    request: { body: json(MemoryPatternDecisionSchema) },
    responses: { 200: saved, ...writeErrors, ...limit, ...denied },
  });

  const decide = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/memories/{id}/decision',
    request: { params: IdParamSchema, body: json(MemoryDecisionSchema) },
    responses: { 200: saved, ...writeErrors, ...limit, ...denied },
  });

  const update = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'patch',
    path: '/me/memories/{id}',
    request: { params: IdParamSchema, body: json(MemoryUpdateSchema) },
    responses: { 200: saved, ...writeErrors, ...denied },
  });

  const removeOne = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'delete',
    path: '/me/memories/{id}',
    request: { params: IdParamSchema },
    responses: { 204: { description: 'Deleted, or nothing to delete' }, ...denied },
  });

  const removeAll = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'delete',
    path: '/me/memories',
    responses: {
      204: { description: 'Every memory deleted, with the dismissed hashes' },
      ...denied,
    },
  });

  const settings = createRoute({
    tags: ['memories'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/memories/settings',
    request: { body: json(MemorySettingsSchema) },
    responses: {
      200: { description: 'The switch as stored (AC12)', ...json(MemorySettingsSchema) },
      400: error('Invalid body, or no profile yet'),
      ...denied,
    },
  });

  return createRouter()
    .openapi(list, async (c) => {
      const query = c.req.valid('query');
      const invalid = checkClientDates({ today: query.today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      return c.json(await service.list(c.var.user.userId, query), 200);
    })
    .openapi(propose, async (c) =>
      c.json(await service.propose(c.var.user.userId, c.req.valid('json')), 200),
    )
    .openapi(decidePattern, async (c) => {
      const body = c.req.valid('json');
      const invalid = checkClientDates({ today: body.today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await service.decidePattern(c.var.user.userId, body);
      if (result.status === 'ok') return c.json({ memory: result.memory }, 200);
      if (result.status === 'limit') return apiError(c, 409, 'memory_limit');
      if (result.status === 'not_found') return apiError(c, 404, 'not_found');
      return apiError(c, 400, 'memory_not_allowed', { text: result.reason });
    })
    .openapi(decide, async (c) => {
      const { id } = c.req.valid('param');
      const result = await service.decide(c.var.user.userId, id, c.req.valid('json'));
      if (result.status === 'ok') return c.json({ memory: result.memory }, 200);
      if (result.status === 'limit') return apiError(c, 409, 'memory_limit');
      if (result.status === 'not_found') return apiError(c, 404, 'not_found');
      return apiError(c, 400, 'memory_not_allowed', { text: result.reason });
    })
    .openapi(update, async (c) => {
      const { id } = c.req.valid('param');
      const result = await service.update(c.var.user.userId, id, c.req.valid('json').text);
      if (result.status === 'ok') return c.json({ memory: result.memory }, 200);
      if (result.status === 'not_allowed') {
        return apiError(c, 400, 'memory_not_allowed', { text: result.reason });
      }
      return apiError(c, 404, 'not_found');
    })
    .openapi(removeOne, async (c) => {
      await deps.store.deleteMemory(c.var.user.userId, c.req.valid('param').id, deps.now());
      return c.body(null, 204);
    })
    .openapi(removeAll, async (c) => {
      await deps.store.deleteMemories(c.var.user.userId);
      return c.body(null, 204);
    })
    .openapi(settings, async (c) => {
      const { enabled } = c.req.valid('json');
      const stored = await deps.store.setMemoryEnabled(c.var.user.userId, enabled, deps.now());
      if (!stored) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json({ enabled }, 200);
    });
}
