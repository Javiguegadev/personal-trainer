/**
 * The committed dish catalog against its checks (spec 025 AC1): the CSVs read without errors, every
 * ingredient is a curated catalog food with values in the snapshot, and every dish passes `checkDish`
 * (allergens, diets, variant intents) and the recipe limits.
 */
import { MealTypeSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { builtDishes, loadDishFiles } from './load';
import { ingredientKeys } from './values';

const files = loadDishFiles();
const built = builtDishes(files);

/**
 * Foods AESAN advises against in pregnancy (Assumptions): raw cured meats, cold-smoked fish, pâtés and
 * liver, soft mould-ripened cheeses, raw sprouts, large predatory fish, raw marinated fish, alcohol.
 */
const PREGNANCY_FOODS = [
  /^d-jamon-(serrano|iberico)$/,
  /^d-(chorizo|salchichon|fuet|salami|cecina|lomo-embuchado)/,
  /^d-salmon-ahumado$/,
  /^d-(pate|higado|higaditos)/,
  /^d-(emperador|atun-fresco|boquerones-vinagre)/,
  /^c-queso-(brie|camembert|azul|roquefort)$/,
  /^b-brotes/,
  /^e-(vino|cerveza$|cerveza-especial|cava|sidra|vermut|sangria|ginebra|ron|whisky|vodka|brandy|licor)/,
];

describe('the dish catalog (spec 025 AC1)', () => {
  it('reads both CSVs and foods.csv without errors', () => {
    expect(files.catalog.errors).toEqual([]);
    expect(files.parsed.errors).toEqual([]);
    expect(files.parsed.dishes.length).toBeGreaterThanOrEqual(60);
  });

  it('uses only catalog foods that are curated and in the snapshot, and nothing else is in it', () => {
    const keys = ingredientKeys(files.parsed.dishes);
    expect(keys.filter((key) => !files.foods.has(key))).toEqual([]);
    expect(keys.filter((key) => files.foods.get(key)?.dietOrigin === null)).toEqual([]);
    expect([...files.values.keys()].sort()).toEqual(keys);
  });

  it('curates only foods some dish uses', () => {
    const used = new Set(ingredientKeys(files.parsed.dishes));
    const curated = files.catalog.entries.filter((e) => e.dietOrigin !== null).map((e) => e.key);
    expect(curated.filter((key) => !used.has(key))).toEqual([]);
  });

  it('passes the checks of every dish: allergens, diets, intents, recipe limits', () => {
    const issues = built
      .filter((d) => d.issues.length)
      .map((d) => ({ dish: d.entry.key, issues: d.issues }));
    expect(issues).toEqual([]);
  });

  it('marks every dish with a food not advised in pregnancy', () => {
    const unmarked = built
      .filter((d) => !d.entry.pregnancyAvoid)
      .flatMap((d) =>
        d.variants.flatMap((v) =>
          v.ingredients
            .filter(({ entry }) => PREGNANCY_FOODS.some((pattern) => pattern.test(entry.key)))
            .map(({ entry }) => `${d.entry.key}: ${entry.key}`),
        ),
      );
    expect(unmarked).toEqual([]);
  });

  it('offers dishes for every meal and diet', () => {
    const count = (meal: string, diet: string) =>
      built.filter(
        (d) => d.entry.mealTypes.includes(meal as never) && d.entry.diets.includes(diet as never),
      ).length;
    for (const meal of MealTypeSchema.options.filter((m) => m !== 'other')) {
      expect(count(meal, 'vegan'), meal).toBeGreaterThanOrEqual(3);
      expect(count(meal, 'omnivore'), meal).toBeGreaterThanOrEqual(8);
    }
  });

  it('keeps simple dishes: at most 8 ingredients, most in 30 minutes or less', () => {
    const quick = built.filter((d) => d.entry.prepMinutes <= 30).length;
    expect(quick / built.length).toBeGreaterThan(0.5);
    for (const dish of built) {
      for (const variant of dish.entry.variants) {
        expect(variant.ingredients.length).toBeLessThanOrEqual(8);
      }
    }
  });
});
