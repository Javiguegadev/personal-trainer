import {
  DishDietSchema,
  DishVariantSchema,
  EU_ALLERGENS,
  MEAL_PLAN_LIMITS,
  MealTypeSchema,
  type DishDiet,
  type DishVariant,
  type EuAllergen,
  type MealType,
} from '@pt/contracts';
import { parseCsv } from '../catalog/parse';

/**
 * The dish catalog (spec 025 part a), our own content in two CSVs: `dishes.csv`, one row per dish, and
 * `dish-variants.csv`, one row per version of a dish with its ingredients for one serving. Lists inside
 * a cell are separated by `|`; an ingredient is a catalog food's key and its quantity in the food's
 * unit (`c-arroz-basmati-cocido 150`).
 */

export const DISH_COLUMNS = [
  'key',
  'name_es',
  'name_en',
  'meal_types',
  'diets',
  'allergens',
  'prep_minutes',
  'pregnancy_avoid',
  'steps_es',
  'steps_en',
] as const;

export const DISH_VARIANT_COLUMNS = ['dish_key', 'variant', 'ingredients'] as const;

/** The meals a dish can suit: every meal of a plan (`other` is not one). */
const PLAN_MEALS = MealTypeSchema.options.filter((meal) => meal !== 'other');

export interface DishIngredientEntry {
  /** The catalog food's key. */
  foodKey: string;
  /** For one serving, in the food's unit (g, or ml for a drink). */
  quantity: number;
}

export interface DishVariantEntry {
  variant: DishVariant;
  ingredients: DishIngredientEntry[];
}

export interface DishEntry {
  key: string;
  nameEs: string;
  nameEn: string;
  mealTypes: MealType[];
  diets: DishDiet[];
  allergens: EuAllergen[];
  prepMinutes: number;
  pregnancyAvoid: boolean;
  stepsEs: string[];
  stepsEn: string[];
  /** In the order of `DISH_VARIANTS`. */
  variants: DishVariantEntry[];
}

export interface DishParseResult {
  dishes: DishEntry[];
  /** The file, the line (1 = header) and the reason, for rows that cannot be used. */
  errors: { file: 'dishes' | 'variants'; line: number; reason: string }[];
}

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const INGREDIENT = /^([a-z0-9]+(?:-[a-z0-9]+)*)\s+(\d+(?:\.\d)?)$/;
const QUANTITY_MAX = 2000;

const list = (cell: string) =>
  cell
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);

/** Values of a cell that all belong to `allowed`, without repeats; or the reason they do not. */
function members<T extends string>(
  cell: string,
  allowed: readonly T[],
  what: string,
  prefix = '',
): T[] | string {
  const values: T[] = [];
  for (const name of list(cell)) {
    const value = allowed.find((a) => a === `${prefix}${name}`);
    if (!value) return `unknown ${what} "${name}"`;
    if (values.includes(value)) return `repeated ${what} "${name}"`;
    values.push(value);
  }
  return values;
}

function header(rows: string[][], columns: readonly string[]): boolean {
  const first = rows[0];
  return !!first && first.map((h) => h.trim()).join(',') === columns.join(',');
}

/** Parses and validates the dish CSVs; invalid rows are reported, never imported (AC1). */
export function parseDishes(dishesCsv: string, variantsCsv: string): DishParseResult {
  const errors: DishParseResult['errors'] = [];
  const dishRows = parseCsv(dishesCsv);
  const variantRows = parseCsv(variantsCsv);
  if (!header(dishRows, DISH_COLUMNS)) {
    errors.push({ file: 'dishes', line: 1, reason: `header must be ${DISH_COLUMNS.join(',')}` });
  }
  if (!header(variantRows, DISH_VARIANT_COLUMNS)) {
    errors.push({
      file: 'variants',
      line: 1,
      reason: `header must be ${DISH_VARIANT_COLUMNS.join(',')}`,
    });
  }
  if (errors.length) return { dishes: [], errors };

  const dishes = new Map<string, DishEntry>();
  dishRows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const fail = (reason: string) =>
      errors.push({ file: 'dishes', line, reason: `${cells[0]?.trim() || '?'}: ${reason}` });
    if (cells.length !== DISH_COLUMNS.length) {
      return fail(`expected ${DISH_COLUMNS.length} fields, got ${cells.length}`);
    }
    const [key, nameEs, nameEn, meals, diets, allergens, prep, pregnancy, stepsEs, stepsEn] =
      cells.map((cell) => cell.trim()) as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];
    if (!KEY.test(key)) return fail('key must be kebab-case ASCII');
    if (dishes.has(key)) return fail('duplicate key');
    if (!nameEs || !nameEn) return fail('name_es and name_en are required');
    const mealTypes = members(meals, PLAN_MEALS, 'meal type');
    if (typeof mealTypes === 'string') return fail(mealTypes);
    if (!mealTypes.length) return fail('meal_types is required');
    const dietList = members(diets, DishDietSchema.options, 'diet');
    if (typeof dietList === 'string') return fail(dietList);
    if (!dietList.length) return fail('diets is required');
    const allergenList = members(allergens, EU_ALLERGENS, 'allergen', 'en:');
    if (typeof allergenList === 'string') return fail(allergenList);
    const prepMinutes = Number(prep);
    if (
      !Number.isInteger(prepMinutes) ||
      prepMinutes < MEAL_PLAN_LIMITS.prepMinutesMin ||
      prepMinutes > MEAL_PLAN_LIMITS.prepMinutesMax
    ) {
      return fail(
        `prep_minutes must be ${MEAL_PLAN_LIMITS.prepMinutesMin}–${MEAL_PLAN_LIMITS.prepMinutesMax}`,
      );
    }
    if (pregnancy !== '' && pregnancy !== 'yes')
      return fail('pregnancy_avoid must be yes or empty');
    const es = list(stepsEs);
    const en = list(stepsEn);
    if (!es.length || es.length !== en.length) {
      return fail('steps_es and steps_en must list the same number of steps');
    }
    dishes.set(key, {
      key,
      nameEs,
      nameEn,
      mealTypes,
      diets: dietList,
      allergens: allergenList,
      prepMinutes,
      pregnancyAvoid: pregnancy === 'yes',
      stepsEs: es,
      stepsEn: en,
      variants: [],
    });
  });

  variantRows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const fail = (reason: string) =>
      errors.push({
        file: 'variants',
        line,
        reason: `${cells[0]?.trim() || '?'}/${cells[1]?.trim() || '?'}: ${reason}`,
      });
    if (cells.length !== DISH_VARIANT_COLUMNS.length) {
      return fail(`expected ${DISH_VARIANT_COLUMNS.length} fields, got ${cells.length}`);
    }
    const [dishKey, variantCell, ingredientsCell] = cells.map((cell) => cell.trim()) as [
      string,
      string,
      string,
    ];
    const dish = dishes.get(dishKey);
    if (!dish) return fail('unknown dish');
    const variant = DishVariantSchema.safeParse(variantCell);
    if (!variant.success) return fail(`unknown variant "${variantCell}"`);
    if (dish.variants.some((v) => v.variant === variant.data)) return fail('repeated variant');
    const ingredients: DishIngredientEntry[] = [];
    for (const part of list(ingredientsCell)) {
      const match = INGREDIENT.exec(part);
      if (!match) return fail(`ingredient must be "food-key quantity": "${part}"`);
      const quantity = Number(match[2]);
      if (!(quantity >= 1 && quantity <= QUANTITY_MAX)) {
        return fail(`quantity out of range: "${part}"`);
      }
      if (ingredients.some((i) => i.foodKey === match[1])) {
        return fail(`repeated ingredient "${match[1]}"`);
      }
      ingredients.push({ foodKey: match[1]!, quantity });
    }
    if (!ingredients.length) return fail('ingredients is required');
    dish.variants.push({ variant: variant.data, ingredients });
  });

  const order = DishVariantSchema.options;
  for (const dish of dishes.values()) {
    dish.variants.sort((a, b) => order.indexOf(a.variant) - order.indexOf(b.variant));
  }
  return { dishes: [...dishes.values()], errors };
}
