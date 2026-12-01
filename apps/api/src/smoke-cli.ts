import { runSmoke } from './smoke';

/**
 * `pnpm smoke <api-url> <web-url> [version]` (spec 018 AC6), after every production deploy. Exits
 * non-zero when a check fails.
 */
const [apiUrl, webUrl, version] = process.argv.slice(2).filter((arg) => arg !== '--');

if (!apiUrl || !webUrl) {
  console.error('Usage: pnpm smoke <api-url> <web-url> [version]');
  process.exit(2);
}

const checks = await runSmoke({ apiUrl, webUrl, version, fetch });
for (const result of checks) {
  console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}: ${result.detail}`);
}
const failed = checks.filter((result) => !result.ok).length;
console.log(failed === 0 ? 'Smoke passed.' : `Smoke failed: ${failed} check(s).`);
process.exit(failed === 0 ? 0 : 1);
