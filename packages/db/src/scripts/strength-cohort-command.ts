/**
 * The arguments and the environment check of `seed:strength-cohort` (spec 024 AC16, decision D3): the
 * synthetic users go only to the dev project named by `DEV_SUPABASE_REF`, never to production.
 */
export const SEED_USAGE = `Usage:
  pnpm --filter @pt/db seed:strength-cohort            create the synthetic users (a second run changes nothing)
  pnpm --filter @pt/db seed:strength-cohort --remove   delete them

Dev only: .env needs DEV_SUPABASE_REF (the dev project's ref), and its Supabase URL and DATABASE_URL
must name that project.`;

export type SeedCommand = { action: 'seed' } | { action: 'remove' } | { error: string };

export function parseSeedCommand(args: readonly string[]): SeedCommand {
  if (args.length === 0) return { action: 'seed' };
  if (args.length === 1 && args[0] === '--remove') return { action: 'remove' };
  return { error: `Unknown arguments: ${args.join(' ')}` };
}

export interface SeedEnvironment {
  supabaseUrl: string;
  serviceRoleKey: string;
  databaseUrl: string;
}

type Env = Readonly<Record<string, string | undefined>>;

const value = (env: Env, name: string): string | null => env[name]?.trim() || null;

/** A Supabase project ref: lower-case letters and digits (20 today). */
const REF = /^[a-z0-9]{10,40}$/;

/**
 * D3: the seed's environment, or why it refuses. `APP_ENV` must be unset or `development`, and both the
 * Supabase URL (`https://<ref>.supabase.co`) and `DATABASE_URL` (the pooler's `postgres.<ref>` user or
 * the direct `db.<ref>.supabase.co` host) must name `DEV_SUPABASE_REF`. No message repeats a value.
 */
export function devEnvironment(env: Env): SeedEnvironment | { error: string } {
  const appEnv = value(env, 'APP_ENV');
  if (appEnv && appEnv !== 'development') {
    return {
      error: 'APP_ENV is not "development": the synthetic users go to the dev project only.',
    };
  }
  const ref = value(env, 'DEV_SUPABASE_REF');
  if (!ref) return { error: "DEV_SUPABASE_REF is not set: add the dev project's ref to .env." };
  if (!REF.test(ref)) return { error: 'DEV_SUPABASE_REF is not a Supabase project ref.' };

  const supabaseUrl = value(env, 'SUPABASE_URL') ?? value(env, 'EXPO_PUBLIC_SUPABASE_URL');
  if (!supabaseUrl) return { error: 'SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) is not set.' };
  if (hostOf(supabaseUrl) !== `${ref}.supabase.co`) {
    return { error: 'The Supabase URL is not the dev project of DEV_SUPABASE_REF.' };
  }

  const serviceRoleKey = value(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceRoleKey) return { error: 'SUPABASE_SERVICE_ROLE_KEY is not set.' };

  const databaseUrl = value(env, 'DATABASE_URL');
  if (!databaseUrl) return { error: 'DATABASE_URL is not set.' };
  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    return { error: 'DATABASE_URL is not a connection URL.' };
  }
  const pooler = decodeURIComponent(database.username) === `postgres.${ref}`;
  const direct = database.hostname.toLowerCase() === `db.${ref}.supabase.co`;
  if (!pooler && !direct) {
    return { error: 'DATABASE_URL is not the dev project of DEV_SUPABASE_REF.' };
  }
  return { supabaseUrl: supabaseUrl.replace(/\/+$/, ''), serviceRoleKey, databaseUrl };
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}
