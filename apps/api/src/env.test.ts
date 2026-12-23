import { ApiErrorSchema, HealthResponseSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { PRODUCTION_REQUIRED, readEnv } from './env';
import { appFromEnv } from './runtime';

/** Every variable production needs, with values that must never appear in an answer. */
const PRODUCTION = {
  APP_ENV: 'production',
  SUPABASE_URL: 'https://prod.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'secret-service-role',
  DATABASE_URL: 'postgres://user:secret-password@pooler.supabase.com:6543/postgres',
  ANTHROPIC_API_KEY: 'sk-secret',
  WEB_ORIGINS: 'https://app.example.com',
  SENTRY_DSN: 'https://key@o1.ingest.de.sentry.io/1',
  AI_DAILY_BUDGET_USD: '2',
  BETA_INVITE_ONLY: 'true',
};

describe('readEnv (spec 018 AC2)', () => {
  it('reads a complete production environment', () => {
    const { config, problems } = readEnv(PRODUCTION);
    expect(problems).toEqual({});
    expect(config).toMatchObject({
      production: true,
      environment: 'production',
      webOrigins: ['https://app.example.com'],
      aiDailyBudgetUsd: 2,
      betaInviteOnly: true,
      supabase: { url: 'https://prod.supabase.co' },
    });
  });

  it('names every required variable that is missing or blank in production', () => {
    for (const name of PRODUCTION_REQUIRED) {
      expect(readEnv({ ...PRODUCTION, [name]: undefined }).problems).toEqual({ [name]: 'missing' });
      expect(readEnv({ ...PRODUCTION, [name]: '  ' }).problems).toEqual({ [name]: 'missing' });
    }
  });

  it('does not take the app public Supabase URL in production', () => {
    const env = {
      ...PRODUCTION,
      SUPABASE_URL: undefined,
      EXPO_PUBLIC_SUPABASE_URL: 'https://x.co',
    };
    expect(readEnv(env).problems).toEqual({ SUPABASE_URL: 'missing' });
  });

  it('keeps dev as today: nothing required, no budget, no invite list', () => {
    const { config, problems } = readEnv({ EXPO_PUBLIC_SUPABASE_URL: 'https://dev.supabase.co' });
    expect(problems).toEqual({});
    expect(config).toMatchObject({
      production: false,
      environment: 'development',
      version: '0.0.0',
      port: 8787,
      webOrigins: ['http://localhost:8081'],
      supabase: null,
      aiDailyBudgetUsd: null,
      betaInviteOnly: false,
      sentryDsn: null,
    });
  });

  it('rejects invalid values in any environment', () => {
    expect(readEnv({ AI_DAILY_BUDGET_USD: 'two' }).problems).toEqual({
      AI_DAILY_BUDGET_USD: 'invalid',
    });
    expect(readEnv({ AI_DAILY_BUDGET_USD: '-1' }).problems).toEqual({
      AI_DAILY_BUDGET_USD: 'invalid',
    });
    expect(readEnv({ BETA_INVITE_ONLY: 'yes' }).problems).toEqual({ BETA_INVITE_ONLY: 'invalid' });
    expect(readEnv({ WEB_ORIGINS: 'https://app.example.com/' }).problems).toEqual({
      WEB_ORIGINS: 'invalid',
    });
    expect(readEnv({ WEB_ORIGINS: 'app.example.com' }).problems).toEqual({
      WEB_ORIGINS: 'invalid',
    });
  });

  it('accepts a zero budget (every AI feature off) and several origins', () => {
    const { config, problems } = readEnv({
      AI_DAILY_BUDGET_USD: '0',
      WEB_ORIGINS: 'https://a.example.com, http://localhost:8081',
    });
    expect(problems).toEqual({});
    expect(config.aiDailyBudgetUsd).toBe(0);
    expect(config.webOrigins).toEqual(['https://a.example.com', 'http://localhost:8081']);
  });

  it('takes the version from APP_VERSION, else from the Vercel commit', () => {
    expect(
      readEnv({ APP_VERSION: '1.2.0', VERCEL_GIT_COMMIT_SHA: 'abcdef123' }).config.version,
    ).toBe('1.2.0');
    expect(readEnv({ VERCEL_GIT_COMMIT_SHA: 'abcdef123456' }).config.version).toBe('abcdef1');
  });

  it('reads the assistant lab accounts in lower case, none when unset (spec 019 AC14)', () => {
    expect(readEnv(PRODUCTION).config.assistantLabEmails).toEqual([]);
    expect(
      readEnv({ ASSISTANT_LAB_EMAILS: ' Ana@Example.com, ,bo@example.com ' }).config
        .assistantLabEmails,
    ).toEqual(['ana@example.com', 'bo@example.com']);
  });

  it('lets synthetic users into the strength cohorts only in dev (spec 024 AC16)', () => {
    expect(readEnv({}).config.strengthCohortSynthetic).toBe(false);
    const dev = readEnv({ STRENGTH_COHORT_SYNTHETIC: 'include' });
    expect(dev.problems).toEqual({});
    expect(dev.config.strengthCohortSynthetic).toBe(true);
    expect(readEnv({ STRENGTH_COHORT_SYNTHETIC: 'yes' }).problems).toEqual({
      STRENGTH_COHORT_SYNTHETIC: 'invalid',
    });
    const production = readEnv({ ...PRODUCTION, STRENGTH_COHORT_SYNTHETIC: 'include' });
    expect(production.problems).toEqual({ STRENGTH_COHORT_SYNTHETIC: 'invalid' });
    expect(production.config.strengthCohortSynthetic).toBe(false);
  });

  it('opens the premium AI to the lab accounts by default (spec 028 AC8)', () => {
    expect(readEnv({}).config).toMatchObject({ premiumAiAccess: 'lab', cronSecret: null });
    expect(readEnv({}).config.expoAccessToken).toBeNull();
    expect(readEnv({ EXPO_ACCESS_TOKEN: ' expo ' }).config.expoAccessToken).toBe('expo');
    expect(readEnv({ ...PRODUCTION }).problems).toEqual({});
    const beta = readEnv({ PREMIUM_AI_ACCESS: 'beta', CRON_SECRET: ' s3cret ' });
    expect(beta.problems).toEqual({});
    expect(beta.config).toMatchObject({ premiumAiAccess: 'beta', cronSecret: 's3cret' });
    expect(readEnv({ PREMIUM_AI_ACCESS: 'everyone' }).problems).toEqual({
      PREMIUM_AI_ACCESS: 'invalid',
    });
  });
});

describe('a misconfigured production API (spec 018 AC2)', () => {
  const { app } = appFromEnv({
    ...PRODUCTION,
    ANTHROPIC_API_KEY: undefined,
    SENTRY_DSN: undefined,
    AI_DAILY_BUDGET_USD: 'lots',
  });

  it('answers /health with 503 misconfigured and the names only', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(ApiErrorSchema.parse(JSON.parse(text))).toMatchObject({
      code: 'misconfigured',
      fields: {
        ANTHROPIC_API_KEY: 'missing',
        SENTRY_DSN: 'missing',
        AI_DAILY_BUDGET_USD: 'invalid',
      },
    });
    for (const secret of ['secret', 'sk-', 'lots', 'prod.supabase.co']) {
      expect(text).not.toContain(secret);
    }
  });

  it('answers every other route with 503 too', async () => {
    for (const path of ['/me', '/foods/search?q=pollo', '/openapi.json', '/nope']) {
      const res = await app.request(path);
      expect(res.status).toBe(503);
      expect(ApiErrorSchema.parse(await res.json()).code).toBe('misconfigured');
    }
  });

  it('still answers the web origin CORS preflight', async () => {
    const res = await app.request('/me', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://app.example.com',
        'access-control-request-method': 'GET',
      },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
  });
});

describe('a dev API without Supabase', () => {
  it('serves /health only, as before', async () => {
    const { app } = appFromEnv({ APP_VERSION: '9.9.9' });
    const health = await app.request('/health');
    expect(health.status).toBe(200);
    expect(HealthResponseSchema.parse(await health.json()).version).toBe('9.9.9');
    expect((await app.request('/me')).status).toBe(404);
  });
});

describe('the Sign in with Apple key (spec 018 AC11)', () => {
  const APPLE = {
    APPLE_CLIENT_ID: 'com.javiguegadev.personaltrainer',
    APPLE_TEAM_ID: 'TEAM123456',
    APPLE_KEY_ID: 'KEY1234567',
    APPLE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
  };

  it('is optional, and read whole with the PEM line breaks restored', () => {
    expect(readEnv({}).config.apple).toBeNull();
    const { config, problems } = readEnv(APPLE);
    expect(problems).toEqual({});
    expect(config.apple).toMatchObject({ clientId: APPLE.APPLE_CLIENT_ID, keyId: 'KEY1234567' });
    expect(config.apple?.privateKey).toBe(
      '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
    );
  });

  it('names the variables missing from a partial key', () => {
    const { config, problems } = readEnv({ ...APPLE, APPLE_KEY_ID: undefined, APPLE_TEAM_ID: '' });
    expect(config.apple).toBeNull();
    expect(problems).toEqual({ APPLE_KEY_ID: 'missing', APPLE_TEAM_ID: 'missing' });
  });
});
