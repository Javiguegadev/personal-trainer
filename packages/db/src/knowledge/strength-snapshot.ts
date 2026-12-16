/**
 * Writes the strength references of the mock backend (spec 024):
 *
 *   pnpm --filter @pt/db strength:snapshot
 *
 * Reads the committed OpenPowerlifting summary and `derived.csv`, and writes
 * `api-client/src/mock/strength.json` (see `strength/mock.ts`). Run it after changing a norm, the
 * summary or a ratio, then run the tests. No database needed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDerived } from './strength/build';
import { formatMockStrengthData, mockStrengthData, mockStrengthPath } from './strength/mock';
import type { OplSummary } from './strength/opl';

const here = dirname(fileURLToPath(import.meta.url));
const summary = JSON.parse(
  readFileSync(resolve(here, 'strength/opl-summary.json'), 'utf8'),
) as OplSummary;
const derived = parseDerived(readFileSync(resolve(here, 'strength/derived.csv'), 'utf8'));
const data = mockStrengthData(summary, derived);
writeFileSync(mockStrengthPath, formatMockStrengthData(data));
console.log(`${data.anchors.length} anchor rows, ${data.derived.length} derived lifts`);
