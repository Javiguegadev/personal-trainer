import { createRoute, type z } from '@hono/zod-openapi';
import {
  ApiErrorSchema,
  MEAL_PHOTO_LIMITS,
  MealPhotoIdParamSchema,
  MealPhotoSchema,
  MealPhotoSettingsSchema,
  MealPhotoSettingsUpdateSchema,
  MealPhotosQuerySchema,
  MealPhotosResponseSchema,
  MealPhotoUploadSchema,
} from '@pt/contracts';
import { bodyLimit } from 'hono/body-limit';
import type { Deps } from '../../deps';
import { apiError, createRouter, errorBody } from '../../http';
import { requireAuth, requireConsent } from '../../middleware/auth';
import {
  deleteAllMealPhotos,
  deleteMealPhoto,
  photosAllowed,
  setKeepMealPhotos,
  uploadMealPhoto,
  withLinks,
} from '../../services/meal-photos';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const error = (description: string) => ({ description, ...json(ApiErrorSchema) });

/** The image in base64 (4/3 of its bytes) plus the rest of the request. */
const BODY_MAX = Math.ceil((MEAL_PHOTO_LIMITS.imageBytesMax * 4) / 3) + 4 * 1024;

/**
 * The photos kept with the meals (spec 043), free on every plan. A path of its own: the food log, which
 * reaches the AI and the professionals, never carries them. A user under 18 or with `ed_soft_stop` keeps
 * and sees none, but can always count and delete the ones from before (AC12).
 */
export function mealPhotoRoutes(deps: Deps) {
  const auth = requireAuth(deps);
  const consent = requireConsent(deps.store);
  const denied = { 401: error('Unauthenticated'), 403: error('Consent required') };

  const list = createRoute({
    tags: ['meal-photos'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/meal-photos',
    request: { query: MealPhotosQuerySchema },
    responses: {
      200: {
        description: 'The photos of the range, with links for 1 hour; none for the users of AC12',
        ...json(MealPhotosResponseSchema),
      },
      400: error('Invalid range (`from` after `to`, or more than 31 days)'),
      ...denied,
    },
  });

  const getSettings = createRoute({
    tags: ['meal-photos'],
    middleware: [auth, consent] as const,
    method: 'get',
    path: '/me/meal-photos/settings',
    responses: {
      200: { description: 'The switch and how many are kept', ...json(MealPhotoSettingsSchema) },
      ...denied,
    },
  });

  const putSettings = createRoute({
    tags: ['meal-photos'],
    middleware: [auth, consent] as const,
    method: 'put',
    path: '/me/meal-photos/settings',
    request: { body: json(MealPhotoSettingsUpdateSchema) },
    responses: {
      200: { description: 'The switch as stored', ...json(MealPhotoSettingsSchema) },
      400: error('Invalid body, or no profile yet'),
      401: error('Unauthenticated'),
      403: error('Consent required, or `photos_unavailable` when turning it on (AC12)'),
    },
  });

  const put = createRoute({
    tags: ['meal-photos'],
    method: 'put',
    path: '/me/meal-photos/{id}',
    middleware: [
      auth,
      consent,
      bodyLimit({
        maxSize: BODY_MAX,
        onError: (c) => c.json(errorBody('image_too_large'), 413),
      }),
    ] as const,
    request: { params: MealPhotoIdParamSchema, body: json(MealPhotoUploadSchema) },
    responses: {
      200: { description: 'The photo kept; the same id twice keeps one', ...json(MealPhotoSchema) },
      400: error('Not a JPEG, a side over 1024 px, or a day in the future'),
      401: error('Unauthenticated'),
      403: error('Consent required, or `photos_unavailable` (AC12)'),
      409: error('`meal_photos_full`: 3 on the meal; `id_taken`'),
      413: error('`image_too_large`'),
      429: error('`daily_limit` (AC17)'),
    },
  });

  const remove = createRoute({
    tags: ['meal-photos'],
    middleware: [auth, consent] as const,
    method: 'delete',
    path: '/me/meal-photos/{id}',
    request: { params: MealPhotoIdParamSchema },
    responses: {
      204: { description: 'Deleted (also when it did not exist)' },
      400: error('Invalid id'),
      ...denied,
    },
  });

  const removeAll = createRoute({
    tags: ['meal-photos'],
    middleware: [auth, consent] as const,
    method: 'delete',
    path: '/me/meal-photos',
    responses: { 204: { description: 'Every photo was deleted' }, ...denied },
  });

  return (
    createRouter()
      .openapi(list, async (c) => {
        const { from, to } = c.req.valid('query');
        const { userId } = c.var.user;
        c.header('cache-control', 'no-store');
        if (!(await photosAllowed(deps, userId))) return c.json({ photos: [] }, 200);
        const photos = await deps.store.listMealPhotos(userId, from, to);
        return c.json(
          { photos: await withLinks(deps, userId, photos, MEAL_PHOTO_LIMITS.urlSeconds) },
          200,
        );
      })
      // Before `/{id}`, so "settings" is never read as an id.
      .openapi(getSettings, async (c) =>
        c.json(await deps.store.getMealPhotoSettings(c.var.user.userId), 200),
      )
      .openapi(putSettings, async (c) => {
        const { enabled } = c.req.valid('json');
        const { userId } = c.var.user;
        if (enabled && !(await photosAllowed(deps, userId))) {
          return apiError(c, 403, 'photos_unavailable');
        }
        const settings = await setKeepMealPhotos(deps, userId, enabled);
        return settings
          ? c.json(settings, 200)
          : apiError(c, 400, 'validation_error', { profile: 'required' });
      })
      .openapi(put, async (c) => {
        const { id } = c.req.valid('param');
        const { userId } = c.var.user;
        if (!(await photosAllowed(deps, userId))) return apiError(c, 403, 'photos_unavailable');
        const result = await uploadMealPhoto(deps, userId, id, c.req.valid('json'));
        switch (result.status) {
          case 'ok':
            return c.json(result.photo, 200);
          case 'invalid':
            return apiError(c, 400, 'validation_error', { [result.field]: 'invalid' });
          case 'too_large':
            return apiError(c, 413, 'image_too_large');
          case 'meal_full':
            return apiError(c, 409, 'meal_photos_full');
          case 'taken':
            return apiError(c, 409, 'id_taken');
          case 'daily_limit':
            return apiError(c, 429, 'daily_limit');
        }
      })
      .openapi(remove, async (c) => {
        await deleteMealPhoto(deps, c.var.user.userId, c.req.valid('param').id);
        return c.body(null, 204);
      })
      .openapi(removeAll, async (c) => {
        await deleteAllMealPhotos(deps, c.var.user.userId);
        return c.body(null, 204);
      })
  );
}
