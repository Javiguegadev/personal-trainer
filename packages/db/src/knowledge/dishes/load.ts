import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCatalog, type CatalogEntry, type CatalogParseResult } from '../catalog/parse';
import { buildDishes, type BuiltDish, type IngredientValues } from './build';
import { parseDishes, type DishParseResult } from './parse';
import { parseIngredientValues } from './values';

/** The committed dish files and what they read as, for the scripts and the tests. */

export const dishesDir = dirname(fileURLToPath(import.meta.url));
export const valuesPath = resolve(dishesDir, 'ingredient-values.csv');
const read = (name: string) => readFileSync(resolve(dishesDir, name), 'utf8');

export interface DishFiles {
  catalog: CatalogParseResult;
  parsed: DishParseResult;
  /** The curated catalog by key. */
  foods: Map<string, CatalogEntry>;
  /** The committed snapshot; empty before the first `dishes:snapshot`. */
  values: Map<string, IngredientValues>;
}

export function loadDishFiles(): DishFiles {
  const catalog = parseCatalog(read('../catalog/foods.csv'));
  const parsed = parseDishes(read('dishes.csv'), read('dish-variants.csv'));
  const values = existsSync(valuesPath)
    ? parseIngredientValues(readFileSync(valuesPath, 'utf8'))
    : new Map<string, IngredientValues>();
  return {
    catalog,
    parsed,
    foods: new Map(catalog.entries.map((e) => [e.key, e])),
    values,
  };
}

/** Every dish of the files with its values and issues, from the snapshot. */
export function builtDishes(files: DishFiles = loadDishFiles()): BuiltDish[] {
  return buildDishes(files.parsed.dishes, files.foods, files.values);
}
