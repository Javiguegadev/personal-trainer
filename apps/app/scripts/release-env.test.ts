import { describe, expect, it } from 'vitest';
import { assertReleaseEnv, isRelease, releaseEnvProblems } from './release-env';

const production = {
  APP_ENV: 'production',
  EXPO_PUBLIC_API_URL: 'https://api.personal-trainer-app.es',
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-key',
  EXPO_PUBLIC_LEGAL_URL: 'https://app.personal-trainer-app.es/legal',
  EXPO_PUBLIC_SENTRY_DSN: 'https://key@o1.ingest.de.sentry.io/2',
};

describe('release bundles (spec 018 AC3)', () => {
  it('recognises a release: APP_ENV, a Vercel production deploy or an EAS release profile', () => {
    expect(isRelease({ APP_ENV: 'production' })).toBe(true);
    expect(isRelease({ VERCEL_ENV: 'production' })).toBe(true);
    expect(isRelease({ EAS_BUILD_PROFILE: 'production' })).toBe(true);
    expect(isRelease({ EAS_BUILD_PROFILE: 'preview' })).toBe(true);
    expect(isRelease({ EAS_BUILD_PROFILE: 'development' })).toBe(false);
    expect(isRelease({ VERCEL_ENV: 'preview' })).toBe(false);
    expect(isRelease({})).toBe(false);
  });

  it('lets a complete production environment build', () => {
    expect(releaseEnvProblems(production)).toEqual([]);
    expect(() => assertReleaseEnv(production)).not.toThrow();
  });

  it('refuses the mock backend in a release', () => {
    expect(releaseEnvProblems({ ...production, EXPO_PUBLIC_MOCK_BACKEND: '1' })).toEqual([
      'EXPO_PUBLIC_MOCK_BACKEND must not be set',
    ]);
  });

  it('names every missing value, never a value', () => {
    const problems = releaseEnvProblems({ EAS_BUILD_PROFILE: 'production' });
    expect(problems).toEqual([
      'EXPO_PUBLIC_API_URL is missing',
      'EXPO_PUBLIC_SUPABASE_URL is missing',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY is missing',
      'EXPO_PUBLIC_LEGAL_URL is missing',
      'EXPO_PUBLIC_SENTRY_DSN is missing',
    ]);
    expect(() => assertReleaseEnv({ VERCEL_ENV: 'production' })).toThrow(
      /Release build refused \(spec 018 AC3\): EXPO_PUBLIC_API_URL is missing/,
    );
  });

  it('refuses a dev API URL (http, localhost or a LAN IP) in a release', () => {
    for (const url of [
      'http://api.example.com',
      'https://localhost:8787',
      'https://192.168.1.20',
    ]) {
      expect(releaseEnvProblems({ ...production, EXPO_PUBLIC_API_URL: url })).toEqual([
        'EXPO_PUBLIC_API_URL must be a public https URL',
      ]);
    }
    expect(releaseEnvProblems({ ...production, EXPO_PUBLIC_LEGAL_URL: 'not a url' })).toEqual([
      'EXPO_PUBLIC_LEGAL_URL must be a public https URL',
    ]);
  });

  it('checks nothing outside a release (dev, tests, E2E with the mock)', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_MOCK_BACKEND: '1' })).toEqual([]);
    expect(() => assertReleaseEnv({})).not.toThrow();
  });
});
