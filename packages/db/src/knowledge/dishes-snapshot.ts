/**
 * Writes the values of the dish ingredients from the CIQUAL files (spec 025 AC1, AC6):
 *
 *   pnpm --filter @pt/db dishes:snapshot
 *
 * Reads `catalog/foods.csv` and the dish CSVs, writes `dishes/ingredient-values.csv` (per 100 of each
 * food's unit, as `import:foods` stores them), the review `docs/knowledge/dish-review.md` and the
 * dishes of the mock backend (`api-client/src/mock/dishes.json`). Run it after changing a dish or an
 * ingredient, then run the tests. No database needed.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ciqualCatalogRows, repoRoot } from './ciqual/cache';
import { buildDishes } from './dishes/build';
import { loadDishFiles, valuesPath } from './dishes/load';
import { formatMockDishData, mockDishData, mockDishesPath } from './dishes/mock';
import { formatDishReview } from './dishes/report';
import { formatIngredientValues, ingredientKeys, valuesFromRows } from './dishes/values';

async function main() {
  const files = loadDishFiles();
  const errors = [
    ...files.catalog.errors.map((e) => `foods.csv line ${e.line}: ${e.reason}`),
    ...files.parsed.errors.map((e) => `${e.file} line ${e.line}: ${e.reason}`),
  ];
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  const keys = ingredientKeys(files.parsed.dishes);
  const unknown = keys.filter((key) => !files.foods.has(key));
  if (unknown.length) {
    console.error(`Not in foods.csv: ${unknown.join(', ')}`);
    process.exit(1);
  }
  const report = await ciqualCatalogRows(keys.map((key) => files.foods.get(key)!));
  for (const skipped of report.skipped) console.error(`Skipped ${skipped.key}: ${skipped.reason}`);
  const values = valuesFromRows(report.rows, keys);
  writeFileSync(valuesPath, formatIngredientValues(values));

  const built = buildDishes(files.parsed.dishes, files.foods, values);
  writeFileSync(resolve(repoRoot, 'docs/knowledge/dish-review.md'), formatDishReview(built));
  writeFileSync(mockDishesPath, formatMockDishData(mockDishData({ ...files, values })));
  const withIssues = built.filter((d) => d.issues.length);
  console.log(
    `${values.size} ingredients, ${built.length} dishes, ${withIssues.length} with issues`,
  );
  for (const dish of withIssues) {
    console.log(`- ${dish.entry.key}: ${dish.issues.map((i) => JSON.stringify(i)).join('; ')}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
