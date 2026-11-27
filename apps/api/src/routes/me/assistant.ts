import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  AssistantAskRequestSchema,
  AssistantAskResponseSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { askAssistant } from '../../services/assistant';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The questions assistant (spec 015): a short answer about the user's targets, today's session and the
 * weekly review, from a context slice built here. It changes nothing besides the sticky `ed_soft_stop`
 * (AC11) and stores nothing besides the `ai_usage` row; the conversation lives on the device (AC4, AC20).
 */
export function assistantRoutes(deps: Deps) {
  const auth = requireAuth(deps.verifyToken);
  const consent = requireConsent(deps.store);

  const ask = createRoute({
    method: 'post',
    path: '/me/assistant/ask',
    tags: ['assistant'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: AssistantAskRequestSchema } } },
    },
    responses: {
      200: {
        description: 'The answer with its sources, or a fixed reply (AC6–AC14)',
        content: { 'application/json': { schema: AssistantAskResponseSchema } },
      },
      400: error('Invalid body, `today` out of range, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      429: error('`ai_cap_reached`: 20 answered questions per UTC day (AC15)'),
      503: error('`ai_unavailable`: the model failed or timed out; it does not count (AC16)'),
    },
  });

  return createRouter().openapi(ask, async (c) => {
    const request = c.req.valid('json');
    const invalid = checkClientDates({ today: request.today }, deps.now());
    if (invalid) return apiError(c, 400, 'validation_error', invalid);
    const result = await askAssistant(deps, c.var.user.userId, request);
    if (result === 'no_profile') {
      return apiError(c, 400, 'validation_error', { profile: 'required' });
    }
    if (result === 'cap_reached') return apiError(c, 429, 'ai_cap_reached');
    if (result === 'ai_unavailable') return apiError(c, 503, 'ai_unavailable');
    return c.json(result, 200);
  });
}
