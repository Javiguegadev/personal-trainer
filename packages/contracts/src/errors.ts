import { z } from 'zod';

/** Machine-readable error codes. The app maps each code to an i18n key (`errors.<code>`). */
export const ApiErrorCodeSchema = z.enum([
  'unauthorized',
  'consent_required',
  // The app accepted a consent text that is not the current one: the app is older than the API
  'consent_outdated',
  'validation_error',
  'age_blocked',
  'rate_limited',
  'ai_unavailable',
  'not_found',
  'internal_error',
  // The database has no free connection (a 503 the app retries)
  'server_busy',
  // Scanned products, custom foods and the label photo (spec 006)
  'product_not_found',
  'product_incomplete',
  'lookup_unavailable',
  'ai_cap_reached',
  /** Completed, reached already, or without days left (spec 036 AC4). */
  'challenge_not_available',
  'image_too_large',
  'food_limit_reached',
  // Daily feedback (spec 008)
  'feedback_unavailable',
  // Custom exercises (spec 009)
  'exercise_limit_reached',
  'id_taken',
  // Routine (spec 010)
  'program_exists',
  // Weekly review (spec 014)
  'review_decided',
  'review_stale',
  // The way out of the numbers-hidden mode (spec 017)
  'soft_stop_locked',
  // Beta readiness (spec 018): the invite list, a server without its production configuration and a
  // refused Apple authorization code
  'not_invited',
  'invite_removed',
  'misconfigured',
  'apple_unavailable',
  // Recipes (spec 020): a recipe cannot be an ingredient of another
  'recipe_in_recipe',
  // Professional accounts (spec 022): not a professional, waiting for the check, suspended; a request
  // already sent; a client under 18; the client limit; a scope held by another link; the targets a
  // professional cannot propose; a routine changed since its proposal
  'not_professional',
  'professional_pending',
  'professional_suspended',
  'professional_exists',
  'adult_only',
  'client_limit',
  'scope_taken',
  'targets_not_allowed',
  'stale',
  // Proposals (spec 022 part b): 5 pending per link; one already decided or withdrawn; one expired
  'proposals_limit',
  'proposal_decided',
  'proposal_expired',
  // Community recipes (spec 026): a text or alias refused by the screening, a declared diet an
  // ingredient breaks, an alias taken or changed too soon, no alias yet, a recipe that cannot be
  // published, one's own recipe rated, a recipe reported twice, a daily limit reached
  'text_rejected',
  'diet_mismatch',
  'alias_taken',
  'alias_change_too_soon',
  'alias_required',
  'not_publishable',
  'own_recipe',
  'already_reported',
  'daily_limit',
  // AI jobs and premium access (spec 028): a premium feature off on the user's plan, a job of that
  // kind already running, a job that finished before its cancel
  'not_entitled',
  'job_running',
  'job_finished',
  // The AI meal plan (spec 025 part c): menus are not offered (ed_soft_stop, pregnancy, no targets)
  'menus_unavailable',
  // The AI workout program (spec 030): not offered (pregnancy, ed_soft_stop, an injury screen that
  // stops it), and a start without the injury screen while the profile declares an injury
  'programs_unavailable',
  'injury_screen_required',
  // The AI's memory (spec 032): 30 active already, and a text it never keeps (health, body, amounts)
  'memory_limit',
  'memory_not_allowed',
  // Adaptive training (spec 031): a proposal already decided, and one that is not the latest or whose
  // routine changed since
  'adaptation_decided',
  'adaptation_stale',
  // Meal photos (spec 043): 3 on the meal already, and a user who has none in the app (AC12)
  'meal_photos_full',
  'photos_unavailable',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string(),
  /** Field path → error code, for form validation (e.g. `{ heightCm: 'too_small' }`). */
  fields: z.record(z.string(), z.string()).optional(),
  /** The id of a 500, also on its Sentry report, so a tester's screenshot finds it (spec 018 AC13). */
  requestId: z.string().optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
