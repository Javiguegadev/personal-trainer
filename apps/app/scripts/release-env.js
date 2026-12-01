// The guard of every release bundle (spec 018 AC3). Metro loads it (metro.config.js), so it runs
// wherever a JavaScript bundle is made: the web export on Vercel, the native builds on EAS and the
// EAS Updates. A release without the production values, or with the mock backend, fails to build
// instead of shipping an app that cannot sign in.

/** The public values every release bundle needs (they are inlined into the bundle). */
const REQUIRED = [
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_LEGAL_URL',
  'EXPO_PUBLIC_SENTRY_DSN',
];

/** The URLs a release opens: https only, never this computer or a LAN IP. */
const URLS = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_LEGAL_URL'];

/** EAS build profiles that ship against production (eas.json). */
const RELEASE_PROFILES = ['production', 'preview'];

/**
 * A release bundle: `APP_ENV=production` (set in the EAS `production` environment, so builds and
 * updates get it), a production deploy on Vercel, or an EAS build of a release profile.
 * @param {Record<string, string | undefined>} env
 */
function isRelease(env) {
  return (
    env.APP_ENV === 'production' ||
    env.VERCEL_ENV === 'production' ||
    RELEASE_PROFILES.includes(env.EAS_BUILD_PROFILE ?? '')
  );
}

/** @param {string} value */
function isPublicHttps(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * What is wrong with a release's environment (names only, never values: a log may be public).
 * Empty when the bundle may be built.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
function releaseEnvProblems(env) {
  if (!isRelease(env)) return [];
  const problems = [];
  if (env.EXPO_PUBLIC_MOCK_BACKEND) problems.push('EXPO_PUBLIC_MOCK_BACKEND must not be set');
  for (const name of REQUIRED) {
    const value = env[name]?.trim();
    if (!value) problems.push(`${name} is missing`);
    else if (URLS.includes(name) && !isPublicHttps(value)) {
      problems.push(`${name} must be a public https URL`);
    }
  }
  return problems;
}

/**
 * Throws when a release's environment is wrong (spec 018 AC3).
 * @param {Record<string, string | undefined>} env
 */
function assertReleaseEnv(env) {
  const problems = releaseEnvProblems(env);
  if (problems.length > 0) {
    throw new Error(`Release build refused (spec 018 AC3): ${problems.join('; ')}.`);
  }
}

module.exports = { isRelease, releaseEnvProblems, assertReleaseEnv };
