import { OpenAPIHono } from '@hono/zod-openapi';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { randomUUID } from 'node:crypto';
import type { AuthUser, Deps } from './deps';
import { errorBody } from './http';
import { silentMonitor, type Monitor } from './monitor';
import { withAiBudget } from './services/ai-budget';
import { healthRoutes } from './routes/health';
import { communityRoutes } from './routes/community';
import { cronRoutes } from './routes/internal/cron';
import { foodRoutes } from './routes/foods';
import { dishRoutes } from './routes/foods/dishes';
import { draftRoutes } from './routes/foods/drafts';
import { feedbackRoutes } from './routes/me/feedback';
import { productRoutes } from './routes/foods/products';
import { recipeRoutes } from './routes/foods/recipes';
import { meRoutes } from './routes/me';
import { onboardingRoutes } from './routes/onboarding';
import { planRoutes } from './routes/plan';
import { proRoutes } from './routes/pro';
import { trainingRoutes } from './routes/training';
import { isDbBusy } from './store/db-busy';

/** Seconds a client should wait before it retries a `server_busy` answer. */
const DB_BUSY_RETRY_AFTER_SECONDS = 2;

export interface AppConfig {
  /** Browser origins allowed by CORS (Expo web, landing). Native apps send no Origin header. */
  webOrigins: string[];
  version: string;
  /** DB and auth. Without them (missing env in dev) only `/health` is served. */
  deps?: Deps;
  /** Unexpected exceptions go here (spec 018 AC13). Default: nothing is sent. */
  monitor?: Monitor;
  /**
   * Variables missing or invalid (spec 018 AC2): every route, `/health` included, answers 503
   * `misconfigured` with their names (never their values).
   */
  misconfigured?: Record<string, string>;
}

/** Hono env of the whole app: every request has an id; `requireAuth` sets the user. */
export interface AppEnv {
  Variables: { requestId: string; user?: AuthUser };
}

export function createApp(config: AppConfig) {
  const app = new OpenAPIHono<AppEnv>();
  const monitor = config.monitor ?? silentMonitor;

  app.use(
    '*',
    // The id of a photo is the name of its file, which never reaches the logs (spec 043 AC16).
    logger((line) => console.log(line.replace(/(\/meal-photos\/)[0-9a-f-]{36}/gi, '$1:id'))),
  );
  app.use('*', cors({ origin: config.webOrigins, credentials: true }));
  // The id a 500 answers with and its Sentry report carries (AC13), also as a response header.
  app.use('*', async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('x-request-id', requestId);
    await next();
  });

  const misconfigured = config.misconfigured;
  if (misconfigured) {
    app.use('*', async (c) => c.json(errorBody('misconfigured', misconfigured), 503));
    return app;
  }

  app.route('/', healthRoutes(config));
  if (config.deps) {
    // Every model call of every route asks the global daily budget first (spec 018 AC14).
    const deps = withAiBudget(config.deps);
    app.route('/', meRoutes(deps));
    app.route('/', onboardingRoutes(deps));
    app.route('/', productRoutes(deps));
    app.route('/', recipeRoutes(deps));
    app.route('/', draftRoutes(deps));
    app.route('/', feedbackRoutes(deps));
    app.route('/', foodRoutes(deps));
    app.route('/', dishRoutes(deps));
    app.route('/', trainingRoutes(deps));
    app.route('/', planRoutes(deps));
    app.route('/', proRoutes(deps));
    app.route('/', communityRoutes(deps));
    app.route('/', cronRoutes(deps));
  }

  app.doc('/openapi.json', {
    openapi: '3.1.0',
    info: { title: 'Personal Trainer API', version: config.version },
  });

  app.notFound((c) => c.json(errorBody('not_found'), 404));

  app.onError(async (err, c) => {
    // Malformed JSON and similar client errors raised by Hono's validators (never reported).
    if (err instanceof HTTPException && err.status < 500) {
      return c.json(errorBody('validation_error'), 400);
    }
    const requestId = c.get('requestId');
    // The database had no free connection: the app retries a 5xx, so the account sees a delay, not
    // an error. One warning issue counts how often it happens, instead of an error per route.
    if (isDbBusy(err)) {
      console.warn(`[${requestId}] ${c.req.method} ${c.req.routePath}: database busy`);
      monitor.warning('Database busy: no free connection in the pool', ['db-busy']);
      await monitor.flush();
      c.header('Retry-After', String(DB_BUSY_RETRY_AFTER_SECONDS));
      return c.json({ ...errorBody('server_busy'), requestId }, 503);
    }
    console.error(`[${requestId}] ${c.req.method} ${c.req.routePath}`, err);
    monitor.exception(err, {
      route: c.req.routePath,
      method: c.req.method,
      requestId,
      userId: c.get('user')?.userId ?? null,
    });
    await monitor.flush();
    return c.json({ ...errorBody('internal_error'), requestId }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
