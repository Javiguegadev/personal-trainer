import { OpenAPIHono } from '@hono/zod-openapi';
import type { ApiErrorBody, ApiErrorCode } from '@pt/contracts';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import type { AuthUser } from './deps';

/** Hono env for authenticated routers: `requireAuth` sets `user`. */
export interface AuthEnv {
  /** `requestId` is set for every request by `createApp` (spec 018 AC13). */
  Variables: { user: AuthUser; requestId: string };
}

const MESSAGES: Record<ApiErrorCode, string> = {
  unauthorized: 'A valid access token is required',
  consent_required: 'Health-data consent is required',
  consent_outdated: 'This consent text is not the current one: update the app',
  validation_error: 'Invalid request',
  age_blocked: 'This app is not available under 16',
  rate_limited: 'Too many requests, try again later',
  ai_unavailable: 'The assistant is unavailable, use the form instead',
  not_found: 'Not found',
  internal_error: 'Something went wrong',
  server_busy: 'The server is busy, try again in a few seconds',
  product_not_found: 'Unknown product',
  product_incomplete: 'The product has no usable nutrition values',
  lookup_unavailable: 'The product database did not answer, try again',
  ai_cap_reached: 'Daily limit of label photos reached, fill in the form instead',
  challenge_not_available: 'This challenge can no longer be chosen',
  image_too_large: 'The image is too large',
  food_limit_reached: 'Too many foods of your own',
  feedback_unavailable: 'The daily feedback is not available for this profile',
  exercise_limit_reached: 'Too many exercises of your own',
  id_taken: 'This id is already used',
  program_exists: 'Another routine is active: delete it first',
  review_decided: 'This weekly review was already decided',
  review_stale: 'A newer weekly review replaces this one',
  soft_stop_locked: 'This way out of the numbers-hidden mode is not open',
  not_invited: 'This beta is by invitation only',
  invite_removed: 'The invitation to this beta has ended',
  misconfigured: 'The server is not configured',
  apple_unavailable: 'Apple did not accept the authorization code',
  recipe_in_recipe: 'A recipe cannot be an ingredient of another recipe',
  not_professional: 'Only verified professionals can do this',
  professional_pending: 'The professional request is being checked',
  professional_suspended: 'The professional account is suspended',
  professional_exists: 'A professional request was already sent',
  adult_only: 'Linking a professional needs an adult account',
  client_limit: 'The client limit of the beta is reached',
  scope_taken: 'Another professional holds this scope: end that link first',
  targets_not_allowed: 'Targets cannot be proposed to this client',
  stale: 'It changed since the proposal',
  proposals_limit: 'This link already has the most pending proposals',
  proposal_decided: 'The proposal is already decided or withdrawn',
  proposal_expired: 'The proposal has expired',
  text_rejected: 'A text or the alias was refused: change what the field says',
  diet_mismatch: 'An ingredient does not fit the declared diet',
  alias_taken: 'Another user has this alias',
  alias_change_too_soon: 'The alias can change once every 30 days',
  alias_required: 'Choose an alias before publishing',
  not_publishable: 'This recipe cannot be published',
  own_recipe: 'You cannot rate or report your own recipe',
  already_reported: 'You already reported this recipe',
  daily_limit: 'The daily limit is reached, try again tomorrow',
  not_entitled: 'This feature is not on your plan',
  job_running: 'A job of this kind is already running',
  job_finished: 'The job already finished',
  menus_unavailable: 'Proposed menus are not available for this profile',
  programs_unavailable: 'AI workout programs are not available for this profile',
  injury_screen_required: 'The injury screen must be answered first',
  memory_limit: 'There are already 30 active memories',
  memory_not_allowed: 'This text cannot be remembered',
  adaptation_decided: 'This training proposal is already decided',
  adaptation_stale: 'The proposal is not the latest, or the routine changed since',
  meal_photos_full: 'The meal has the most photos it can hold',
  photos_unavailable: 'Meal photos are not available for this account',
};

export function errorBody(code: ApiErrorCode, fields?: Record<string, string>): ApiErrorBody {
  return fields ? { code, message: MESSAGES[code], fields } : { code, message: MESSAGES[code] };
}

export function apiError<S extends ContentfulStatusCode>(
  c: Context,
  status: S,
  code: ApiErrorCode,
  fields?: Record<string, string>,
) {
  return c.json(errorBody(code, fields), status);
}

/** Zod issues → `{ "heightCm": "too_big", "dietaryPrefs.allergies.0": "too_big" }` (AC22). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    fields[key] ??= issue.code;
  }
  return fields;
}

/** Router whose request validation failures use the shared error shape. */
export function createRouter() {
  return new OpenAPIHono<AuthEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(errorBody('validation_error', fieldErrors(result.error)), 400);
      }
    },
  });
}
