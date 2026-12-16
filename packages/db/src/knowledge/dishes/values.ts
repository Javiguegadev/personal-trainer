import type { BuildReport } from '../build';
import { parseCsv } from '../catalog/parse';
import type { IngredientValues } from './build';
import type { DishEntry } from './parse';

/**
 * The snapshot of the dish ingredients' values (`ingredient-values.csv`): per 100 of each food's unit,
 * as `import:foods` stores them, so the dish checks (AC1) and the plan tests on the real catalog (AC6)
 * run offline. The values come from Ciqual 2025 (Anses, Licence Ouverte / Etalab 2.0);
 * `dishes:snapshot` writes the file from the CIQUAL files and `import:dishes` refuses to run when the
 * two differ.
 */

export const VALUE_COLUMNS = ['key', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'] as const;

/** Every catalog food the dishes use, sorted. */
export function ingredientKeys(dishes: readonly DishEntry[]): string[] {
  const keys = new Set<string>();
  for (const dish of dishes) {
    for (const variant of dish.variants) {
      for (const ingredient of variant.ingredients) keys.add(ingredient.foodKey);
    }
  }
  return [...keys].sort();
}

/** The values of `keys` from the catalog rows built from CIQUAL. */
export function valuesFromRows(
  rows: BuildReport['rows'],
  keys: readonly string[],
): Map<string, IngredientValues> {
  const byKey = new Map(rows.map((row) => [row.entry.key, row.values]));
  const values = new Map<string, IngredientValues>();
  for (const key of keys) {
    const v = byKey.get(key);
    if (v) {
      values.set(key, {
        kcal: v.kcal,
        proteinG: v.proteinG,
        carbsG: v.carbsG,
        fatG: v.fatG,
        fiberG: v.fiberG,
      });
    }
  }
  return values;
}

/** The snapshot file. */
export function formatIngredientValues(values: ReadonlyMap<string, IngredientValues>): string {
  const lines = [...values.keys()].sort().map((key) => {
    const v = values.get(key)!;
    return [key, v.kcal, v.proteinG, v.carbsG, v.fatG, v.fiberG ?? ''].join(',');
  });
  return [VALUE_COLUMNS.join(','), ...lines, ''].join('\n');
}

export function parseIngredientValues(csv: string): Map<string, IngredientValues> {
  const [header, ...rows] = parseCsv(csv);
  if (!header || header.join(',') !== VALUE_COLUMNS.join(',')) {
    throw new Error(`ingredient-values.csv: header must be ${VALUE_COLUMNS.join(',')}`);
  }
  const values = new Map<string, IngredientValues>();
  for (const [key, kcal, protein, carbs, fat, fiber] of rows) {
    values.set(key!, {
      kcal: Number(kcal),
      proteinG: Number(protein),
      carbsG: Number(carbs),
      fatG: Number(fat),
      fiberG: fiber === '' || fiber === undefined ? null : Number(fiber),
    });
  }
  return values;
}

/** The keys whose values differ between two snapshots, or that only one has. */
export function differentValues(
  a: ReadonlyMap<string, IngredientValues>,
  b: ReadonlyMap<string, IngredientValues>,
): string[] {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].sort().filter((key) => {
    const x = a.get(key);
    const y = b.get(key);
    return (
      !x ||
      !y ||
      x.kcal !== y.kcal ||
      x.proteinG !== y.proteinG ||
      x.carbsG !== y.carbsG ||
      x.fatG !== y.fatG ||
      x.fiberG !== y.fiberG
    );
  });
}
