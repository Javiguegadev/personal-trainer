import { and, createDb, eq, isNotNull, schema } from '@pt/db';
import { refreshOffAlcohol } from './off/alcohol-refresh';
import { createOffClient } from './off/client';

/**
 * `pnpm --filter @pt/api off:alcohol [--dry-run]` (spec 023 D4): reads again in Open Food Facts every
 * scanned product in ml and marks the alcoholic ones, so they stop counting as water. Run it once on
 * each database after migration 0023, with DATABASE_URL and OFF_CONTACT_EMAIL set. About one product
 * a second.
 */
const dryRun = process.argv.includes('--dry-run');
const { DATABASE_URL, OFF_CONTACT_EMAIL } = process.env;
if (!DATABASE_URL) {
  console.error('DATABASE_URL is missing.');
  process.exit(2);
}

const db = createDb(DATABASE_URL);
const { foods } = schema;
try {
  const rows = await db
    .select({
      id: foods.id,
      barcode: foods.barcode,
      name: foods.nameEs,
      containsAlcohol: foods.containsAlcohol,
    })
    .from(foods)
    .where(and(eq(foods.origin, 'off'), eq(foods.quantityUnit, 'ml'), isNotNull(foods.barcode)));
  const products = rows.flatMap((row) => (row.barcode ? [{ ...row, barcode: row.barcode }] : []));
  console.log(`${products.length} scanned products in ml${dryRun ? ' (dry run)' : ''}.`);
  const userAgent = OFF_CONTACT_EMAIL
    ? `PersonalTrainer/alcohol-refresh (${OFF_CONTACT_EMAIL})`
    : 'PersonalTrainer/alcohol-refresh';
  const report = await refreshOffAlcohol({
    products,
    lookup: createOffClient({ fetch, userAgent }),
    save: async (id, containsAlcohol) => {
      await db.update(foods).set({ containsAlcohol }).where(eq(foods.id, id));
    },
    // Open Food Facts allows 100 product reads a minute.
    wait: () => new Promise((resolve) => setTimeout(resolve, 1000)),
    dryRun,
  });
  const names = (list: { name: string; barcode: string }[]) =>
    list.map((p) => `\n  ${p.barcode}  ${p.name}`).join('');
  console.log(`Checked: ${report.checked}`);
  console.log(`Marked alcoholic: ${report.marked.length}${names(report.marked)}`);
  console.log(`No longer alcoholic: ${report.cleared.length}${names(report.cleared)}`);
  console.log(`Not in Open Food Facts any more: ${report.notFound.length}`);
  console.log(
    `No answer (run again later): ${report.unavailable.length}${names(report.unavailable)}`,
  );
} finally {
  await db.$client.end();
}
