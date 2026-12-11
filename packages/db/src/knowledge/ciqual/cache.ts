/**
 * The CIQUAL XML files, downloaded to `.cache/knowledge/` (outside git) when they are missing, and the
 * catalog rows built from them. Used by `import:foods`, `import:dishes` and `dishes:snapshot`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalogRows, type BuildReport } from '../build';
import type { CatalogEntry } from '../catalog/parse';
import { CIQUAL_2025 } from '../sources';
import { parseCiqualComposition, toPer100g } from './parse';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../../../..');
export const cacheDir = resolve(repoRoot, '.cache/knowledge');

async function cached(dir: string, name: string, fileId: string): Promise<string> {
  const path = resolve(cacheDir, dir, name);
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    const url = `https://entrepot.recherche.data.gouv.fr/api/access/datafile/${fileId}`;
    console.log(`Downloading ${url} → ${path}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
    writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  }
  return readFileSync(path, 'utf8');
}

/** The catalog rows of `entries` with their CIQUAL values per 100 of their unit (spec 005 AC1, AC2). */
export async function ciqualCatalogRows(entries: readonly CatalogEntry[]): Promise<BuildReport> {
  const ids = new Set(entries.filter((e) => e.source === CIQUAL_2025.id).map((e) => e.sourceId));
  await cached(CIQUAL_2025.id, 'alim.xml', CIQUAL_2025.files.alim);
  const composition = parseCiqualComposition(
    await cached(CIQUAL_2025.id, 'compo.xml', CIQUAL_2025.files.compo),
    ids,
  );
  return buildCatalogRows(entries, (source, sourceId) => {
    if (source !== CIQUAL_2025.id) return null;
    const values = composition.get(sourceId);
    return values ? toPer100g(values) : null;
  });
}
