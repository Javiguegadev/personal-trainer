// After `tsup` on Vercel: gives the API bundle and its source map the same Debug ID and uploads the
// maps to Sentry, so a 500's stack trace points at the TypeScript lines (spec 018 AC13). Without
// SENTRY_AUTH_TOKEN (dev, CI) it does nothing. sentry-cli reads SENTRY_ORG, SENTRY_PROJECT and
// SENTRY_AUTH_TOKEN from the environment.
/* global process, console */
import { spawnSync } from 'node:child_process';

if (!process.env.SENTRY_AUTH_TOKEN) {
  console.log('SENTRY_AUTH_TOKEN not set: API source maps not uploaded.');
  process.exit(0);
}

for (const args of [
  ['sourcemaps', 'inject', 'dist'],
  ['sourcemaps', 'upload', 'dist'],
]) {
  const result = spawnSync('pnpm', ['exec', 'sentry-cli', ...args], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
