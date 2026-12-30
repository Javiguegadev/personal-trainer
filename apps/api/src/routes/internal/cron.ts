import { createHash, timingSafeEqual } from 'node:crypto';
import { createRoute } from '@hono/zod-openapi';
import { ApiErrorSchema, CronDailyResponseSchema } from '@pt/contracts';
import type { Deps } from '../../deps';
import { apiError, createRouter } from '../../http';
import { deleteExpiredAiJobs } from '../../services/ai-jobs';
import { sweepMealPhotos } from '../../services/meal-photos';
import { deleteExpiredMemoryProposals } from '../../services/memory';
import { deleteStalePushDevices } from '../../services/push';

/** Compares in constant time; hashing first makes both sides the same length. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/**
 * The daily Vercel cron (spec 028 AC7, ADR 009; `vercel.json`): Vercel sends
 * `Authorization: Bearer CRON_SECRET`. Without the variable, every call is 401. The weekly batches of
 * specs 031 and 035 will run here too.
 */
export function cronRoutes(deps: Deps) {
  const daily = createRoute({
    tags: ['internal'],
    method: 'get',
    path: '/internal/cron/daily',
    responses: {
      200: {
        description: 'The expired AI jobs, memory proposals, push devices and photos were deleted',
        content: { 'application/json': { schema: CronDailyResponseSchema } },
      },
      401: {
        description: 'No secret, or a wrong one',
        content: { 'application/json': { schema: ApiErrorSchema } },
      },
    },
  });

  return createRouter().openapi(daily, async (c) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '');
    const secret = deps.cronSecret;
    if (!secret || !match || !sameSecret(match[1] as string, secret)) {
      return apiError(c, 401, 'unauthorized');
    }
    const [deletedJobs, deletedMemories, deletedDevices, photos] = await Promise.all([
      deleteExpiredAiJobs(deps),
      deleteExpiredMemoryProposals(deps),
      deleteStalePushDevices(deps),
      sweepMealPhotos(deps),
    ]);
    return c.json({ deletedJobs, deletedMemories, deletedDevices, ...photos }, 200);
  });
}
