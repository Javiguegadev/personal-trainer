/**
 * Imports the strength references of spec 024 (AC7, AC7b):
 *
 *   pnpm --filter @pt/db import:strength
 *
 * Builds the rows from the norms, the committed OpenPowerlifting summary and `derived.csv` (see
 * `strength/build.ts`), upserts the three knowledge sources and replaces `strength_references` in one
 * transaction. Idempotent: a second run writes the same rows. Run `import:exercises` first: the rows
 * point to catalog exercises by their key.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inArray, isNotNull } from 'drizzle-orm';
import { createDb } from '../client';
import { exercises, knowledgeSources, strengthReferences } from '../schema';
import { ACSM_COOPER_NORMS, OPENPOWERLIFTING, PT_STRENGTH_RATIOS } from './sources';
import {
  STRENGTH_REFERENCE_VERSION,
  buildStrengthReferences,
  parseDerived,
} from './strength/build';
import type { OplSummary } from './strength/opl';

const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');
  const summary = JSON.parse(
    readFileSync(resolve(here, 'strength/opl-summary.json'), 'utf8'),
  ) as OplSummary;
  const derived = parseDerived(readFileSync(resolve(here, 'strength/derived.csv'), 'utf8'));
  const rows = buildStrengthReferences(summary, derived);
  const keys = [...new Set(rows.flatMap((r) => (r.anchorKey ? [r.key, r.anchorKey] : [r.key])))];

  const db = createDb(databaseUrl);
  try {
    await db.transaction(async (tx) => {
      for (const definition of [OPENPOWERLIFTING, ACSM_COOPER_NORMS, PT_STRENGTH_RATIOS]) {
        const source = {
          id: definition.id,
          name: definition.name,
          url: definition.url,
          license: definition.license,
          version: definition.version,
          attributionEs: definition.attributionEs,
          attributionEn: definition.attributionEn,
          importedAt: new Date(),
        };
        await tx
          .insert(knowledgeSources)
          .values(source)
          .onConflictDoUpdate({ target: knowledgeSources.id, set: source });
      }
      const found = await tx
        .select({ id: exercises.id, key: exercises.key })
        .from(exercises)
        .where(inArray(exercises.key, keys));
      const idOf = new Map(found.map((e) => [e.key, e.id]));
      const missing = keys.filter((key) => !idOf.has(key));
      if (missing.length > 0) {
        throw new Error(`Run import:exercises first; missing: ${missing.join(', ')}`);
      }
      await tx.delete(strengthReferences).where(isNotNull(strengthReferences.exerciseId));
      for (let i = 0; i < rows.length; i += 200) {
        await tx.insert(strengthReferences).values(
          rows.slice(i, i + 200).map((row) => ({
            exerciseId: idOf.get(row.key)!,
            sex: row.sex,
            ageBand: row.ageBand,
            quantiles: row.quantiles,
            source: row.source,
            version: STRENGTH_REFERENCE_VERSION,
            anchorExerciseId: row.anchorKey ? idOf.get(row.anchorKey)! : null,
            ratio: row.ratio,
            approximate: row.approximate,
          })),
        );
      }
    });
  } finally {
    await db.$client.end();
  }
  const lifts = new Set(rows.map((r) => r.key)).size;
  const pending = derived.filter((d) => d.status === 'pending').length;
  console.log(
    `${rows.length} reference rows (${lifts} lifts × 2 sexes × 5 age bands); ${pending} derived lifts wait for the professional.`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
