/**
 * Reduces OpenPowerlifting's bulk CSV to `opl-summary.json` (spec 024, D4), committed so the import
 * does not need the 800 MB file:
 *
 *   pnpm --filter @pt/db strength:opl
 *
 * Downloads https://openpowerlifting.gitlab.io/opl-csv/files/openpowerlifting-latest.zip to
 * `.cache/knowledge/openpowerlifting/` (outside git) and unzips it there first when it is missing.
 */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseOplRow, splitCsvLine, summarizeOpl, type OplEntry } from './opl';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../../..');
const cacheDir = resolve(root, '.cache/knowledge/openpowerlifting');
const zipUrl = 'https://openpowerlifting.gitlab.io/opl-csv/files/openpowerlifting-latest.zip';

function csvPath(): string | null {
  if (!existsSync(cacheDir)) return null;
  for (const dir of readdirSync(cacheDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const csv = readdirSync(resolve(cacheDir, dir.name)).find((f) => f.endsWith('.csv'));
    if (csv) return resolve(cacheDir, dir.name, csv);
  }
  return null;
}

async function ensureCsv(): Promise<string> {
  const existing = csvPath();
  if (existing) return existing;
  mkdirSync(cacheDir, { recursive: true });
  const zip = resolve(cacheDir, 'openpowerlifting-latest.zip');
  console.log(`Downloading ${zipUrl} → ${zip}`);
  const response = await fetch(zipUrl);
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
  execFileSync('unzip', ['-o', '-q', zip, '-d', cacheDir]);
  const csv = csvPath();
  if (!csv) throw new Error('No CSV in the zip');
  return csv;
}

async function* entries(path: string): AsyncGenerator<OplEntry> {
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  let header: Map<string, number> | null = null;
  for await (const line of lines) {
    const fields = splitCsvLine(line);
    if (header === null) {
      header = new Map(fields.map((name, i) => [name, i]));
      continue;
    }
    const entry = parseOplRow(fields, header);
    if (entry) yield entry;
  }
}

async function main() {
  const path = await ensureCsv();
  console.log(`Reading ${path}`);
  const all: OplEntry[] = [];
  for await (const entry of entries(path)) all.push(entry);
  const summary = summarizeOpl(all);
  const file = resolve(here, 'opl-summary.json');
  const version = path.match(/openpowerlifting-(\d{4}-\d{2}-\d{2})/)?.[1] ?? 'unknown';
  writeFileSync(file, `${JSON.stringify({ version, entries: all.length, ...summary }, null, 2)}\n`);
  console.log(`${all.length} raw SBD entries → ${file}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
