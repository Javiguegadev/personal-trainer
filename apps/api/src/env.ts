/**
 * The API's configuration, read from the environment once at start (spec 018 AC2). In production
 * (`APP_ENV=production`) every variable of `PRODUCTION_REQUIRED` must be set; a missing or invalid one
 * turns every route into 503 `misconfigured`, naming the variables (never their values). In dev a missing
 * variable keeps today's behaviour (no Supabase: `/health` only; no budget; no invite list), but an
 * invalid value is still an error.
 */

export const PRODUCTION_REQUIRED = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
  'ANTHROPIC_API_KEY',
  'WEB_ORIGINS',
  'SENTRY_DSN',
  'AI_DAILY_BUDGET_USD',
  'BETA_INVITE_ONLY',
] as const;

export type EnvProblem = 'missing' | 'invalid';

export interface ApiConfig {
  production: boolean;
  /** `APP_ENV` (`production`, `preview`…), the Sentry environment. `development` when unset. */
  environment: string;
  /** `APP_VERSION`, else the Vercel commit (7 characters), else `0.0.0`. */
  version: string;
  port: number;
  webOrigins: string[];
  /** Null without Supabase (dev only): the API serves `/health` alone. */
  supabase: { url: string; serviceRoleKey: string; databaseUrl: string } | null;
  anthropicApiKey: string | null;
  sentryDsn: string | null;
  /** The global AI budget per UTC day (AC14). Null: no global budget (dev). */
  aiDailyBudgetUsd: number | null;
  /** The closed beta's invite list (AC7). Off in dev, tests and E2E. */
  betaInviteOnly: boolean;
  offContactEmail: string | null;
}

export interface EnvResult {
  config: ApiConfig;
  /** Variable name → problem. Not empty: every route answers 503 `misconfigured`. */
  problems: Record<string, EnvProblem>;
}

type Env = Record<string, string | undefined>;

/** A set, non-blank value, trimmed. */
function value(env: Env, name: string): string | null {
  const raw = env[name]?.trim();
  return raw ? raw : null;
}

function parseOrigins(raw: string): string[] | null {
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (origins.length === 0) return null;
  for (const origin of origins) {
    try {
      // An origin has no path, query or trailing slash: CORS compares it as written.
      if (new URL(origin).origin !== origin) return null;
    } catch {
      return null;
    }
  }
  return origins;
}

function parseBudget(raw: string): number | null {
  // 0 is allowed: it turns every AI feature off (a kill switch).
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  const budget = Number(raw);
  return Number.isFinite(budget) ? budget : null;
}

export function readEnv(env: Env): EnvResult {
  const production = value(env, 'APP_ENV') === 'production';
  const problems: Record<string, EnvProblem> = {};
  if (production) {
    for (const name of PRODUCTION_REQUIRED) if (!value(env, name)) problems[name] = 'missing';
  }

  // Dev reads the app's public Supabase URL too (one `.env` for both); production names its own.
  const supabaseUrl =
    value(env, 'SUPABASE_URL') ?? (production ? null : value(env, 'EXPO_PUBLIC_SUPABASE_URL'));
  const serviceRoleKey = value(env, 'SUPABASE_SERVICE_ROLE_KEY');
  const databaseUrl = value(env, 'DATABASE_URL');

  const originsRaw = value(env, 'WEB_ORIGINS');
  let webOrigins = ['http://localhost:8081'];
  if (originsRaw) {
    const parsed = parseOrigins(originsRaw);
    if (parsed) webOrigins = parsed;
    else problems.WEB_ORIGINS = 'invalid';
  }

  const budgetRaw = value(env, 'AI_DAILY_BUDGET_USD');
  let aiDailyBudgetUsd: number | null = null;
  if (budgetRaw) {
    aiDailyBudgetUsd = parseBudget(budgetRaw);
    if (aiDailyBudgetUsd === null) problems.AI_DAILY_BUDGET_USD = 'invalid';
  }

  const inviteRaw = value(env, 'BETA_INVITE_ONLY');
  if (inviteRaw && inviteRaw !== 'true' && inviteRaw !== 'false') {
    problems.BETA_INVITE_ONLY = 'invalid';
  }

  const commit = value(env, 'VERCEL_GIT_COMMIT_SHA');
  return {
    config: {
      production,
      environment: value(env, 'APP_ENV') ?? 'development',
      version: value(env, 'APP_VERSION') ?? commit?.slice(0, 7) ?? '0.0.0',
      port: Number(value(env, 'API_PORT') ?? 8787),
      webOrigins,
      supabase:
        supabaseUrl && serviceRoleKey && databaseUrl
          ? { url: supabaseUrl, serviceRoleKey, databaseUrl }
          : null,
      anthropicApiKey: value(env, 'ANTHROPIC_API_KEY'),
      sentryDsn: value(env, 'SENTRY_DSN'),
      aiDailyBudgetUsd,
      betaInviteOnly: inviteRaw === 'true',
      offContactEmail: value(env, 'OFF_CONTACT_EMAIL'),
    },
    problems,
  };
}
