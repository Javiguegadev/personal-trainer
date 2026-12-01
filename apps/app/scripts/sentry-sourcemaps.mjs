// Uploads the source maps of an `expo export` (the web app on Vercel, an EAS Update) to Sentry, so
// error reports point at the TypeScript lines (spec 018 AC13), then deletes them from the folder, so
// the web deploy never publishes them. Without SENTRY_AUTH_TOKEN (dev, CI) it only deletes them.
// Usage: node scripts/sentry-sourcemaps.mjs dist
/* global process, console */
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist';

if (process.env.SENTRY_AUTH_TOKEN) {
  // The bin of @sentry/react-native: reads SENTRY_ORG and SENTRY_PROJECT, and the URL from app.json.
  const result = spawnSync('pnpm', ['exec', 'sentry-expo-upload-sourcemaps', dir], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
} else {
  console.log('SENTRY_AUTH_TOKEN not set: source maps not uploaded.');
}

let removed = 0;
for (const file of readdirSync(dir, { recursive: true })) {
  if (String(file).endsWith('.map')) {
    rmSync(join(dir, String(file)));
    removed += 1;
  }
}
console.log(`Removed ${removed} source map(s) from ${dir}.`);
