import { createRoute, type z } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  ChallengesQuerySchema,
  ChallengesResponseSchema,
  ChallengesSeenRequestSchema,
  ChallengesSettingsSchema,
  ChallengeWeekParamSchema,
  ChooseChallengeRequestSchema,
} from '@pt/contracts';
import { checkClientDates, weekStartOf } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { chooseChallenge, getChallenges } from '../../services/challenges';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const error = (description: string) => ({ description, ...json(ApiErrorSchema) });

/** Weekly challenges, points and achievements (spec 036), free on every plan. */
export function challengeRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required') };

  const get = createRoute({
    tags: ['challenges'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/challenges',
    request: { query: ChallengesQuerySchema },
    responses: {
      200: {
        description:
          "The week's challenges (stored on their first read), the achievements and the points; empty when `off` or `hidden`",
        ...json(ChallengesResponseSchema),
      },
      400: error('A `today` far from the server date'),
      ...denied,
    },
  });

  const settings = createRoute({
    tags: ['challenges'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/challenges/settings',
    request: { body: json(ChallengesSettingsSchema) },
    responses: {
      200: { description: 'The switch as stored (AC17)', ...json(ChallengesSettingsSchema) },
      400: error('Invalid body, or no profile yet'),
      ...denied,
    },
  });

  const seen = createRoute({
    tags: ['challenges'],
    middleware: [auth, consent] as const,
    method: 'post',
    path: '/me/challenges/seen',
    request: { body: json(ChallengesSeenRequestSchema) },
    responses: {
      204: { description: 'Marked as told (AC7, AC10)' },
      400: error('Invalid body'),
      ...denied,
    },
  });

  const choose = createRoute({
    tags: ['challenges'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/challenges/{weekStart}',
    request: { params: ChallengeWeekParamSchema, body: json(ChooseChallengeRequestSchema) },
    responses: {
      200: { description: 'The week with the new choice', ...json(ChallengesResponseSchema) },
      400: error('Invalid body, or a `weekStart` that is not a Monday'),
      ...denied,
      404: error('Not the current week, or no challenges to show'),
      409: error('`challenge_not_available`: completed, reached already, or out of days (AC4)'),
    },
  });

  return (
    createRouter()
      .openapi(get, async (c) => {
        const { today } = c.req.valid('query');
        const invalid = checkClientDates({ today }, deps.now());
        if (invalid) return apiError(c, 400, 'validation_error', invalid);
        return c.json(await getChallenges(deps, c.var.user.userId, today), 200);
      })
      // Before `{weekStart}`, which would take the word
      .openapi(settings, async (c) => {
        const { enabled } = c.req.valid('json');
        const { userId } = c.var.user;
        const stored = await deps.store.setChallengesEnabled(userId, enabled, deps.now());
        if (!stored) return apiError(c, 400, 'validation_error', { profile: 'required' });
        return c.json({ enabled }, 200);
      })
      .openapi(seen, async (c) => {
        await deps.store.markChallengesSeen(c.var.user.userId, c.req.valid('json'), deps.now());
        return c.body(null, 204);
      })
      .openapi(choose, async (c) => {
        const { weekStart } = c.req.valid('param');
        const { kind, today } = c.req.valid('json');
        const invalid = checkClientDates({ today }, deps.now());
        if (invalid) return apiError(c, 400, 'validation_error', invalid);
        if (weekStartOf(weekStart) !== weekStart || weekStart > today) {
          return apiError(c, 400, 'validation_error', { weekStart: 'not_monday' });
        }
        const result = await chooseChallenge(deps, c.var.user.userId, weekStart, kind, today);
        if (result === 'not_found') return apiError(c, 404, 'not_found');
        if (result === 'not_available') return apiError(c, 409, 'challenge_not_available');
        return c.json(result, 200);
      })
  );
}
