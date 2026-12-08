import { createRoute } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  VoiceCommandRequestSchema,
  VoiceCommandResponseSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createCatalogCache } from '../../services/foods';
import { createExerciseCatalogCache } from '../../services/training';
import { createVoiceCommander } from '../../services/voice-command';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * Voice commands (spec 021): a spoken or typed command becomes a summary to confirm, a screen to
 * open, a question for the assistant, a reason it could not be done, or the safety reply. Nothing is
 * written here: the app applies the confirmed summary through the existing writes (AC18).
 */
export function voiceRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const runVoiceCommand = createVoiceCommander(deps, {
    getFoodCatalog: createCatalogCache(deps.store, deps.now),
    getExerciseCatalog: createExerciseCatalogCache(deps.store, deps.now),
  });

  const command = createRoute({
    method: 'post',
    path: '/me/voice/command',
    tags: ['voice'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: VoiceCommandRequestSchema } } },
    },
    responses: {
      200: {
        description: 'A summary, a screen, a question, a reason, or the safety reply (AC4)',
        content: { 'application/json': { schema: VoiceCommandResponseSchema } },
      },
      400: error('Invalid body, `localDate` out of range, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required (AC21)'),
      429: error('`ai_cap_reached`: 40 commands per UTC day (AC19)'),
      503: error('`ai_unavailable`: the model failed, timed out or the budget is spent (AC19)'),
    },
  });

  return createRouter().openapi(command, async (c) => {
    const request = c.req.valid('json');
    if (checkClientDates({ today: request.localDate }, deps.now())) {
      return apiError(c, 400, 'validation_error', { localDate: 'implausible' });
    }
    const result = await runVoiceCommand(c.var.user.userId, request);
    if (result === 'no_profile') {
      return apiError(c, 400, 'validation_error', { profile: 'required' });
    }
    if (result === 'cap_reached') return apiError(c, 429, 'ai_cap_reached');
    if (result === 'ai_unavailable') return apiError(c, 503, 'ai_unavailable');
    return c.json(result, 200);
  });
}
