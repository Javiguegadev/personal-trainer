import { createRoute, z } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  AssistantAskRequestSchema,
  AssistantAskResponseSchema,
  AssistantLabsResponseSchema,
  type AssistantStreamEvent,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import { streamSSE } from 'hono/streaming';
import type { Deps } from '../../deps';
import { apiError, createRouter, errorBody } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createCatalogCache } from '../../services/foods';
import { createExerciseCatalogCache } from '../../services/training';
import { askAssistant, isAssistantLab, startAssistantStream } from '../../services/assistant';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

const body = {
  body: { content: { 'application/json': { schema: AssistantAskRequestSchema } } },
};

/** The refusals both routes answer as JSON before the model (spec 015; spec 019 AC1). */
const refusals = {
  400: error('Invalid body, `today` out of range, or no profile yet'),
  401: error('Unauthenticated'),
  403: error('Consent required'),
  429: error(
    '`ai_cap_reached`: 20 answered questions per UTC day (AC15), and no coach answer left (spec 033 AC2)',
  ),
};

/**
 * The questions assistant (spec 015): a short answer about the user's targets, today's session and the
 * weekly review, from a context slice built here. It changes nothing besides the sticky `ed_soft_stop`
 * (AC11) and stores nothing besides the `ai_usage` row; the conversation lives on the device (AC4, AC20).
 * The app reads the answer as a stream (spec 019); the JSON route is its fallback.
 */
export function assistantRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  // What the coach's searches read (spec 033).
  const catalogs = {
    getFoodCatalog: createCatalogCache(deps.store, deps.now),
    getExerciseCatalog: createExerciseCatalogCache(deps.store, deps.now),
  };

  const ask = createRoute({
    method: 'post',
    path: '/me/assistant/ask',
    tags: ['assistant'],
    middleware: [auth, consent] as const,
    request: body,
    responses: {
      200: {
        description: 'The answer with its sources, or a fixed reply (AC6–AC14)',
        content: { 'application/json': { schema: AssistantAskResponseSchema } },
      },
      ...refusals,
      503: error('`ai_unavailable`: the model failed or timed out; it does not count (AC16)'),
    },
  });

  const stream = createRoute({
    method: 'post',
    path: '/me/assistant/ask/stream',
    tags: ['assistant'],
    middleware: [auth, consent] as const,
    request: body,
    responses: {
      200: {
        description:
          'Server-sent events, each `data: <AssistantStreamEvent JSON>`: `sentence` (one checked ' +
          'sentence), then `done` (the whole response) or `error` (`ai_unavailable` when the model ' +
          'failed before any sentence) (spec 019 AC1, AC5). With `coach: true` on a premium plan the ' +
          'coach answers, and `step` events say what it is doing (spec 033 AC1, AC15)',
        content: { 'text/event-stream': { schema: z.string() } },
      },
      ...refusals,
    },
  });

  const labs = createRoute({
    method: 'get',
    path: '/me/assistant/labs',
    tags: ['assistant'],
    middleware: [auth] as const,
    responses: {
      200: {
        description: 'Whether the screen shows the thinking switch (spec 019 AC14)',
        content: { 'application/json': { schema: AssistantLabsResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('Not invited to the closed beta'),
    },
  });

  return createRouter()
    .openapi(ask, async (c) => {
      const request = c.req.valid('json');
      const invalid = checkClientDates({ today: request.today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const result = await askAssistant(deps, c.var.user, request);
      if (result === 'no_profile') {
        return apiError(c, 400, 'validation_error', { profile: 'required' });
      }
      if (result === 'cap_reached') return apiError(c, 429, 'ai_cap_reached');
      if (result === 'ai_unavailable') return apiError(c, 503, 'ai_unavailable');
      return c.json(result, 200);
    })
    .openapi(stream, async (c) => {
      const request = c.req.valid('json');
      const invalid = checkClientDates({ today: request.today }, deps.now());
      if (invalid) return apiError(c, 400, 'validation_error', invalid);
      const run = await startAssistantStream(deps, c.var.user, request, catalogs);
      if (run === 'no_profile') {
        return apiError(c, 400, 'validation_error', { profile: 'required' });
      }
      if (run === 'cap_reached') return apiError(c, 429, 'ai_cap_reached');

      const user = c.var.user;
      const requestId = c.var.requestId;
      return streamSSE(c, async (sse) => {
        // The sentences are released synchronously; the writes go out in order behind them. A
        // closed connection fails a write: the run still ends, so the call is recorded (AC6).
        let writes = Promise.resolve();
        const send = (event: AssistantStreamEvent) => {
          writes = writes
            .then(() => sse.writeSSE({ data: JSON.stringify(event) }))
            .catch(() => undefined);
        };
        try {
          const result = await run({
            onSentence: (text) => send({ type: 'sentence', text }),
            onStep: (step) => send({ type: 'step', step }),
          });
          send(
            result === 'ai_unavailable'
              ? { type: 'error', error: errorBody('ai_unavailable') }
              : { type: 'done', response: result },
          );
        } catch (failure) {
          // The stream has started: the app's error handler cannot answer any more.
          console.error(`[${requestId}] POST /me/assistant/ask/stream`, failure);
          deps.monitor.exception(failure, {
            route: '/me/assistant/ask/stream',
            method: 'POST',
            requestId,
            userId: user.userId,
          });
          send({ type: 'error', error: errorBody('internal_error') });
        }
        await writes;
      });
    })
    .openapi(labs, (c) => c.json({ thinkingSwitch: isAssistantLab(deps, c.var.user) }, 200));
}
