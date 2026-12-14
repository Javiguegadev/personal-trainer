import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  WaterDateParamSchema,
  WaterDayQuerySchema,
  WaterDayResponseSchema,
  WaterEntryDeleteQuerySchema,
  WaterEntryIdParamSchema,
  WaterEntrySaveResponseSchema,
  WaterEntryUpsertRequestSchema,
  WaterHotDayRequestSchema,
  WaterHotDayResponseSchema,
  WaterOwnTargetRequestSchema,
  WaterOwnTargetResponseSchema,
} from '@pt/contracts';
import { checkWaterDay, checkWaterDayLimit, checkWaterWrite } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { countedWithout, loadWaterDay } from '../../services/water';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The water counter (spec 023). Every route needs the current consent: the water drunk is health data
 * (AC13). The target is computed here and by the app with `waterTarget` in @pt/core.
 */
export function waterRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required') };

  const getDay = createRoute({
    tags: ['water'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/water',
    request: { query: WaterDayQuerySchema },
    responses: {
      200: {
        description: 'The day: target and parts, entries, drinks of the food log, 7 days',
        content: { 'application/json': { schema: WaterDayResponseSchema } },
      },
      400: error('A day in the future or more than a year back, or no profile yet'),
      ...denied,
    },
  });

  const putTarget = createRoute({
    tags: ['water'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/water/target',
    request: {
      body: { content: { 'application/json': { schema: WaterOwnTargetRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The own target stored, or null for the computed one (AC3)',
        content: { 'application/json': { schema: WaterOwnTargetResponseSchema } },
      },
      400: error('A target outside 500–5000 ml, or no profile yet'),
      ...denied,
    },
  });

  const putHotDay = createRoute({
    tags: ['water'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/water/days/{date}',
    request: {
      params: WaterDateParamSchema,
      body: { content: { 'application/json': { schema: WaterHotDayRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The chip stored for the day (a newer write wins, AC4)',
        content: { 'application/json': { schema: WaterHotDayResponseSchema } },
      },
      400: error('A day in the future or more than a year back, or a device clock ahead'),
      ...denied,
    },
  });

  const saved = {
    description: 'The entry stored after the write (a newer one if it won), or null',
    content: { 'application/json': { schema: WaterEntrySaveResponseSchema } },
  };

  const putEntry = createRoute({
    tags: ['water'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/water/{id}',
    request: {
      params: WaterEntryIdParamSchema,
      body: { content: { 'application/json': { schema: WaterEntryUpsertRequestSchema } } },
    },
    responses: {
      200: saved,
      400: error('An amount outside 10–2000 ml, a day above 10 L, a day out of range (AC10, AC12)'),
      ...denied,
    },
  });

  const deleteEntry = createRoute({
    tags: ['water'],
    middleware: [auth, consent] as const,
    method: 'delete',
    path: '/me/water/{id}',
    request: { params: WaterEntryIdParamSchema, query: WaterEntryDeleteQuerySchema },
    responses: {
      200: saved,
      400: error('A device clock ahead'),
      ...denied,
    },
  });

  return createRouter()
    .openapi(getDay, async (c) => {
      const { date, today } = c.req.valid('query');
      const invalid = checkWaterDay({ localDate: date, today }, deps.now());
      if (invalid) {
        const { localDate, ...rest } = invalid;
        return apiError(c, 400, 'validation_error', localDate ? { date: localDate } : rest);
      }
      const day = await loadWaterDay(deps, c.var.user.userId, date, today);
      if (!day) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json(day, 200);
    })
    .openapi(putTarget, async (c) => {
      const { ml } = c.req.valid('json');
      const stored = await deps.store.setWaterTarget(c.var.user.userId, ml, deps.now());
      if (!stored) return apiError(c, 400, 'validation_error', { profile: 'required' });
      return c.json({ ml }, 200);
    })
    .openapi(putHotDay, async (c) => {
      const { date } = c.req.valid('param');
      const { hotDay, recordedAt, today } = c.req.valid('json');
      const invalid = checkWaterWrite({ localDate: date, today, recordedAt }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const stored = await deps.store.setWaterHotDay(c.var.user.userId, {
        localDate: date,
        hotDay,
        recordedAt,
      });
      return c.json({ hotDay: stored }, 200);
    })
    .openapi(putEntry, async (c) => {
      const { id } = c.req.valid('param');
      const { today, ...entry } = c.req.valid('json');
      const { userId } = c.var.user;
      const invalid = checkWaterWrite({ ...entry, today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const tooMuch = checkWaterDayLimit(
        await countedWithout(deps, userId, { id, localDate: entry.localDate }),
        entry.ml,
      );
      if (tooMuch) return apiError(c, 400, 'validation_error', tooMuch);
      const stored = await deps.store.upsertWaterEntry(userId, { id, ...entry }, deps.now());
      return c.json({ entry: stored }, 200);
    })
    .openapi(deleteEntry, async (c) => {
      const { id } = c.req.valid('param');
      const { recordedAt, today } = c.req.valid('query');
      const invalid = checkWaterWrite({ localDate: today, today, recordedAt }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const stored = await deps.store.deleteWaterEntry(c.var.user.userId, id, recordedAt);
      return c.json({ entry: stored }, 200);
    });
}
