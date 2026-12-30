import { createRoute } from '@hono/zod-openapi';
import {
  MEAL_PHOTO_LIMITS,
  ApiErrorSchema,
  CONSENT_VERSION,
  ConsentRequestSchema,
  ExportResponseSchema,
  MeResponseSchema,
  ProfileInputSchema,
} from '@pt/contracts';
import { addDays, evaluateProfileInput } from '@pt/core';
import type { Deps } from '../../deps';
import { aiJobRoutes } from './ai-jobs';
import { appleRoutes } from './apple';
import { entitlementsRoutes } from './entitlements';
import { assistantRoutes } from './assistant';
import { voiceRoutes } from './voice';
import { mealPlanRoutes } from './meal-plans';
import { workoutProgramRoutes } from './workout-programs';
import { trainingAdaptationRoutes } from './training-adaptation';
import { challengeRoutes } from './challenges';
import { insightRoutes } from './insights';
import { professionalRoutes } from './professional';
import { proposalRoutes } from './proposals';
import { checkinRoutes } from './checkins';
import { healthImportRoutes } from './health-import';
import { strengthRoutes } from './strength';
import { memoryRoutes } from './memories';
import { pushDeviceRoutes } from './push-device';
import { mealPhotoRoutes } from './meal-photos';
import { waterRoutes } from './water';
import { reviewRoutes } from './review';
import { safetyRoutes } from './safety';
import { weekRoutes } from './week';
import { weightRoutes } from './weights';
import { apiError, createRouter } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import { deleteAccount } from '../../services/account';
import { withLinks } from '../../services/meal-photos';
import { saveProfile } from '../../services/profile';
import { meView } from '../../services/targets';

const error = (description: string) => ({
  description,
  content: { 'application/json': { schema: ApiErrorSchema } },
});

/** Every authenticated route but `DELETE /me` and `GET /me/export` answers it with the list on. */
const NOT_INVITED = '`not_invited` or `invite_removed`: the closed beta (spec 018 AC7)';

export function meRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);

  const getMe = createRoute({
    method: 'get',
    path: '/me',
    tags: ['me'],
    middleware: [auth] as const,
    responses: {
      200: {
        description: 'Profile, preferences, current targets, consent and onboarding status',
        content: { 'application/json': { schema: MeResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error(NOT_INVITED),
    },
  });

  const postConsent = createRoute({
    method: 'post',
    path: '/me/consent',
    tags: ['me'],
    middleware: [auth] as const,
    request: { body: { content: { 'application/json': { schema: ConsentRequestSchema } } } },
    responses: {
      204: { description: 'Consent recorded' },
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error(NOT_INVITED),
      409: error(
        '`consent_outdated`: a version of the consent text that is not the current one (an app older than the API)',
      ),
    },
  });

  const putProfile = createRoute({
    method: 'put',
    path: '/me/profile',
    tags: ['me'],
    middleware: [auth, consent] as const,
    request: { body: { content: { 'application/json': { schema: ProfileInputSchema } } } },
    responses: {
      200: {
        description: 'Profile, preferences and new targets stored',
        content: { 'application/json': { schema: MeResponseSchema } },
      },
      400: error('Invalid body'),
      401: error('Unauthenticated'),
      403: error('Consent required'),
      422: error('Under 16 (`age_blocked`): nothing is stored'),
    },
  });

  const getExport = createRoute({
    method: 'get',
    path: '/me/export',
    tags: ['me'],
    // Works after the invite is removed: the person can always take their data (spec 018 AC7).
    middleware: [requireAuth(deps, { invite: 'or-removed' })] as const,
    responses: {
      200: {
        description: 'Every row linked to the account (GDPR art. 15/20)',
        content: { 'application/json': { schema: ExportResponseSchema } },
      },
      401: error('Unauthenticated'),
      403: error('`not_invited`: the closed beta (spec 018 AC7)'),
    },
  });

  const deleteMe = createRoute({
    method: 'delete',
    path: '/me',
    tags: ['me'],
    // Works without an invite: the person can always delete their data (spec 018 AC7).
    middleware: [requireAuth(deps, { invite: 'off' })] as const,
    responses: {
      204: { description: 'Account and every user row deleted' },
      401: error('Unauthenticated'),
    },
  });

  return createRouter()
    .openapi(getMe, async (c) => {
      const { userId } = c.var.user;
      return c.json(await meView(deps, userId), 200);
    })
    .openapi(postConsent, async (c) => {
      const body = c.req.valid('json');
      if (body.version !== CONSENT_VERSION) return apiError(c, 409, 'consent_outdated');
      await deps.store.grantConsent(c.var.user.userId, body.kind, body.version, deps.now());
      return c.body(null, 204);
    })
    .openapi(putProfile, async (c) => {
      const input = c.req.valid('json');
      const { userId } = c.var.user;
      // The last 7 days of the log: the low-BMI recovery rule reads their average (spec 003 AC12).
      const context = await deps.store.getSafetyContext(userId, addDays(input.today, -6));
      // The weekly reviews' calibration stays through a profile save (spec 014 AC8).
      const evaluation = evaluateProfileInput(
        input,
        context.flags,
        deps.now(),
        { storedWeightKg: context.weightKg, entries: context.weights },
        context.energyCalibrationKcal,
      );
      if (evaluation.kind === 'invalid') {
        return apiError(c, 400, 'validation_error', evaluation.fields);
      }
      if (evaluation.kind === 'blocked') return apiError(c, 422, 'age_blocked');
      return c.json(await saveProfile(deps, userId, input, evaluation), 200);
    })
    .openapi(getExport, async (c) => {
      const { userId, email } = c.var.user;
      const record = await deps.store.exportUser(userId);
      const exportedAt = deps.now().toISOString();
      c.header(
        'content-disposition',
        `attachment; filename="personal-trainer-export-${exportedAt.slice(0, 10)}.json"`,
      );
      // The links of the photos work for 24 hours (spec 043 AC14).
      const mealPhotos = await withLinks(
        deps,
        userId,
        record.mealPhotos,
        MEAL_PHOTO_LIMITS.exportUrlSeconds,
      );
      return c.json({ exportedAt, userId, email, ...record, mealPhotos }, 200);
    })
    .openapi(deleteMe, async (c) => {
      await deleteAccount(deps, c.var.user, c.var.requestId);
      return c.body(null, 204);
    })
    .route('/', weightRoutes(deps))
    .route('/', weekRoutes(deps))
    .route('/', checkinRoutes(deps))
    .route('/', healthImportRoutes(deps))
    .route('/', waterRoutes(deps))
    .route('/', mealPhotoRoutes(deps))
    .route('/', strengthRoutes(deps))
    .route('/', reviewRoutes(deps))
    .route('/', insightRoutes(deps))
    .route('/', challengeRoutes(deps))
    .route('/', assistantRoutes(deps))
    .route('/', voiceRoutes(deps))
    .route('/', memoryRoutes(deps))
    .route('/', pushDeviceRoutes(deps))
    .route('/', mealPlanRoutes(deps))
    .route('/', workoutProgramRoutes(deps))
    .route('/', trainingAdaptationRoutes(deps))
    .route('/', safetyRoutes(deps))
    .route('/', appleRoutes(deps))
    .route('/', professionalRoutes(deps))
    .route('/', proposalRoutes(deps))
    .route('/', entitlementsRoutes(deps))
    .route('/', aiJobRoutes(deps));
}
