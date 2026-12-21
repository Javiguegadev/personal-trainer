import { createRoute } from '@hono/zod-openapi';
import {
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  ApiErrorSchema,
  WorkoutProgramAiRequestSchema,
  WorkoutProgramAiSafetyResponseSchema,
} from '@pt/contracts';
import { checkClientDates } from '@pt/core';
import type { Deps } from '../../deps';
import { apiError, createRouter, errorBody } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { createExerciseCatalogCache } from '../../services/training';
import { createWorkoutProgramAi } from '../../services/workout-program-ai';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/**
 * The AI workout program (spec 030): starts a `workout_program` job (spec 028, ADR 009) and answers
 * 202 with it; the app polls `GET /me/ai-jobs/{id}` and shows its result, or the fallback when it fails
 * (AC13). Nothing is written here: "Guardar programa" is the routine and the planner's writes.
 */
export function workoutProgramRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const startWorkoutProgramAi = createWorkoutProgramAi(deps, {
    getExerciseCatalog: createExerciseCatalogCache(deps.store, deps.now),
  });

  const start = createRoute({
    method: 'post',
    path: '/me/workout-programs/ai',
    tags: ['training'],
    middleware: [auth, consent] as const,
    request: {
      body: { content: { 'application/json': { schema: WorkoutProgramAiRequestSchema } } },
    },
    responses: {
      202: {
        description: 'The job, started now or by an earlier try with the same request id (AC8)',
        content: { 'application/json': { schema: AiJobStartResponseSchema } },
      },
      200: {
        description: 'The preference has a safety term: the fixed reply, no job (spec 021 D8)',
        content: { 'application/json': { schema: WorkoutProgramAiSafetyResponseSchema } },
      },
      400: error(
        'Invalid body, an implausible `localDate`, no strength activity, or `injury_screen_required` (AC6)',
      ),
      401: error('Unauthenticated'),
      403: error(
        '`not_entitled` (no AI program on the plan), `programs_unavailable` (AC4, AC6), or no consent',
      ),
      409: {
        description: '`job_running`, with the running job: the app follows it (spec 028 AC2)',
        content: { 'application/json': { schema: AiJobRunningResponseSchema } },
      },
      429: error('`ai_cap_reached`: the daily AI programs are used up'),
    },
  });

  return createRouter().openapi(start, async (c) => {
    const request = c.req.valid('json');
    if (checkClientDates({ today: request.localDate }, deps.now())) {
      return apiError(c, 400, 'validation_error', { localDate: 'implausible' });
    }
    const result = await startWorkoutProgramAi(c.var.user, request);
    switch (result.status) {
      case 'started':
        return c.json({ job: result.job }, 202);
      case 'safety':
        return c.json(result.response, 200);
      case 'no_gym_days':
        return apiError(c, 400, 'validation_error', { plannedActivities: 'no_strength' });
      case 'screen_required':
        return apiError(c, 400, 'injury_screen_required');
      case 'not_entitled':
        return apiError(c, 403, 'not_entitled');
      case 'programs_unavailable':
        return apiError(c, 403, 'programs_unavailable');
      case 'job_running':
        return c.json(
          { ...errorBody('job_running'), code: 'job_running' as const, job: result.job },
          409,
        );
      case 'cap_reached':
        return apiError(c, 429, 'ai_cap_reached');
    }
  });
}
