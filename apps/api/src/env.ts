/**
 * The API's configuration, read from the environment once at start (spec 018 AC2). In production
 * (`APP_ENV=production`) every variable of `PRODUCTION_REQUIRED` must be set; a missing or invalid one
 * turns every route into 503 `misconfigured`, naming the variables (never their values). In dev a missing
 * variable keeps today's behaviour (no Supabase: `/health` only; no budget; no invite list), but an
 * invalid value is still an error.
 */

import { PremiumAccessSchema, type PremiumAccess } from '@pt/contracts';
import type { AppleConfig } from './apple/client';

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
  /** `ASSISTANT_LAB_EMAILS` (spec 019 AC14): who sees the thinking switch, in lower case. */
  assistantLabEmails: string[];
  /**
   * The Sign in with Apple key (AC11): all four variables or none. Without it the API cannot exchange
   * or revoke Apple tokens (dev; Apple sign-in itself still works).
   */
  apple: AppleConfig | null;
  /**
   * `STRENGTH_COHORT_SYNTHETIC=include` (spec 024 AC16): the dev seed's synthetic users count in the
   * strength cohorts. Refused in production, where no synthetic user may ever count.
   */
  strengthCohortSynthetic: boolean;
  /**
   * `PREMIUM_AI_ACCESS` (spec 028 AC8): who gets the premium AI in the beta. `lab` (the default) only the
   * lab accounts of the invite list, `beta` every invited account, `off` nobody.
   */
  premiumAiAccess: PremiumAccess;
  /** `CRON_SECRET` (spec 028 AC7): the bearer Vercel's cron sends. Unset: the cron route answers 401. */
  cronSecret: string | null;
  /** Expo's access token for the push service (spec 034). Null: nothing is pushed. */
  expoAccessToken: string | null;
}

/** All or none: a partial Apple key is a mistake (the missing ones are named). */
const APPLE_VARIABLES = {
  clientId: 'APPLE_CLIENT_ID',
  teamId: 'APPLE_TEAM_ID',
  keyId: 'APPLE_KEY_ID',
  privateKey: 'APPLE_PRIVATE_KEY',
} as const;

function readApple(env: Env, problems: Record<string, EnvProblem>): AppleConfig | null {
  const values = Object.fromEntries(
    Object.entries(APPLE_VARIABLES).map(([key, name]) => [key, value(env, name)]),
  ) as Record<keyof AppleConfig, string | null>;
  const set = Object.values(values).filter(Boolean).length;
  if (set === 0) return null;
  if (set < 4) {
    for (const [key, name] of Object.entries(APPLE_VARIABLES)) {
      if (!values[key as keyof AppleConfig]) problems[name] = 'missing';
    }
    return null;
  }
  return {
    clientId: values.clientId as string,
    teamId: values.teamId as string,
    keyId: values.keyId as string,
    // A one-line secret store keeps the PEM's line breaks as "\n".
    privateKey: (values.privateKey as string).replace(/\\n/g, '\n'),
  };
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

/** A comma-separated list of emails, in lower case; none when unset (spec 019 AC14). */
function parseEmails(raw: string | null): string[] {
  return (raw ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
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

  const syntheticRaw = value(env, 'STRENGTH_COHORT_SYNTHETIC');
  if (syntheticRaw && (syntheticRaw !== 'include' || production)) {
    problems.STRENGTH_COHORT_SYNTHETIC = 'invalid';
  }

  const accessRaw = value(env, 'PREMIUM_AI_ACCESS');
  const access = PremiumAccessSchema.safeParse(accessRaw ?? 'lab');
  if (!access.success) problems.PREMIUM_AI_ACCESS = 'invalid';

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
      assistantLabEmails: parseEmails(value(env, 'ASSISTANT_LAB_EMAILS')),
      apple: readApple(env, problems),
      strengthCohortSynthetic: syntheticRaw === 'include' && !production,
      premiumAiAccess: access.success ? access.data : 'lab',
      cronSecret: value(env, 'CRON_SECRET'),
      expoAccessToken: value(env, 'EXPO_ACCESS_TOKEN'),
    },
    problems,
  };
}
