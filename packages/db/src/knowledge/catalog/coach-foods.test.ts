/**
 * The coach's food search on the real catalog (spec 033 AC8): every allergen and every diet, over every
 * food. It lives here, next to the CSV, because `@pt/core` cannot read files.
 */
import { EU_ALLERGENS, type CoachNutrient, type DietType } from '@pt/contracts';
import {
  coachFoodSearch,
  dietsFor,
  nameAllergens,
  namesFitDiet,
  type CoachFoodEntry,
  type CoachFoodSearchInput,
} from '@pt/core';
import { describe, expect, it } from 'vitest';
import { loadDishFiles } from '../dishes/load';

const { catalog: parsed, values } = loadDishFiles();
/** Values that pass every nutrient's filter, so a food without a snapshot is never left out by them. */
const ANY = { kcal: 100, proteinG: 13, carbsG: 13, fatG: 0, fiberG: 5 };
const CATALOG: CoachFoodEntry[] = parsed.entries.map((e) => ({
  id: e.key,
  origin: 'catalog',
  nameEs: e.nameEs,
  nameEn: e.nameEn,
  synonymsEs: e.synonymsEs,
  popularity: e.popularity,
  per100g: values.get(e.key) ?? ANY,
  unit: e.unit,
  servings: e.servings.map((s) => ({ label: s.labelEs, grams: s.grams })),
  allergens: e.allergens,
  allergensCurated: e.dietOrigin !== null,
  dietOrigin: e.dietOrigin,
  containsAlcohol: e.containsAlcohol,
}));
const byId = new Map(CATALOG.map((f) => [f.id, f]));

type Prefs = NonNullable<CoachFoodSearchInput['prefs']>;
const OMNIVORE: Prefs = { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [] };

/** Every food the search can give: each one asked by its own name, and the rankings. */
function reachable(prefs: Partial<Prefs>): CoachFoodEntry[] {
  const input: CoachFoodSearchInput = {
    catalog: CATALOG,
    prefs: { ...OMNIVORE, ...prefs },
    flags: [],
    locale: 'es',
  };
  const found = new Set<string>();
  const add = (request: Parameters<typeof coachFoodSearch>[0]) => {
    for (const food of coachFoodSearch(request, input).foods) found.add(food.id);
  };
  for (const nutrient of ['protein', 'fiber', 'carbs'] satisfies CoachNutrient[]) add({ nutrient });
  // One food at a time, so the ranking of the others never hides it.
  for (const food of CATALOG) {
    const alone = { ...input, catalog: [food] };
    if (coachFoodSearch({ query: food.nameEs.slice(0, 60) }, alone).foods.length > 0) {
      found.add(food.id);
    }
  }
  return [...found].map((id) => byId.get(id)!);
}

/** The Spanish name a person types for each allergen. */
const TYPED: Record<(typeof EU_ALLERGENS)[number], string> = {
  'en:gluten': 'gluten',
  'en:crustaceans': 'crustáceos',
  'en:eggs': 'huevo',
  'en:fish': 'pescado',
  'en:peanuts': 'cacahuetes',
  'en:soybeans': 'soja',
  'en:milk': 'leche',
  'en:nuts': 'frutos secos',
  'en:celery': 'apio',
  'en:mustard': 'mostaza',
  'en:sesame-seeds': 'sésamo',
  'en:sulphur-dioxide-and-sulphites': 'sulfitos',
  'en:lupin': 'altramuces',
  'en:molluscs': 'moluscos',
};

// Every food, one search each: about a second here, over ten on the shared CI machine.
describe('coach food search over the catalog (AC8)', { timeout: 60_000 }, () => {
  it.each(EU_ALLERGENS)('never gives a food with %s', (allergen) => {
    for (const prefs of [{ allergies: [TYPED[allergen]] }, { restrictions: [TYPED[allergen]] }]) {
      const foods = reachable(prefs);
      expect(foods.length).toBeGreaterThan(40);
      const broken = foods.filter(
        (f) =>
          !f.allergensCurated ||
          f.allergens.includes(allergen) ||
          [f.nameEs, f.nameEn].some((name) => nameAllergens(name).includes(allergen)),
      );
      expect(broken.map((f) => f.nameEs)).toEqual([]);
    }
  });

  it.each(['pescatarian', 'vegetarian', 'vegan'] satisfies DietType[])(
    'never gives a food outside the %s diet',
    (diet) => {
      const foods = reachable({ dietType: diet });
      expect(foods.length).toBeGreaterThan(40);
      const broken = foods.filter(
        (f) =>
          f.dietOrigin === null ||
          !dietsFor([f.dietOrigin]).includes(diet) ||
          !namesFitDiet([f.nameEs], diet),
      );
      expect(broken.map((f) => f.nameEs)).toEqual([]);
    },
  );

  // Written by hand, so a mistake of the dictionary shows (domain review).
  const PULSES = ['Lentejas cocidas', 'Garbanzos en conserva', 'Alubias blancas cocidas', 'Hummus'];
  const MORE_PULSES = ['Guisantes congelados', 'Tofu', 'Crema de cacahuete'];
  const MEAT = ['Pechuga de pollo cruda', 'Jamón serrano', 'Filete de ternera crudo'];
  it.each<[string, Partial<Prefs>, string[]]>([
    [
      'pulses as an allergy',
      { allergies: ['alergia a las legumbres'] },
      [...PULSES, ...MORE_PULSES],
    ],
    ['pulses as a dislike', { dislikes: ['legumbres'] }, PULSES],
    ['meat as an allergy', { allergies: ['carne'] }, MEAT],
    ['no pork', { restrictions: ['sin cerdo'] }, ['Jamón serrano', 'Lomo de cerdo crudo']],
    ['no meat', { restrictions: ['no como carne'] }, MEAT],
    ['halal', { restrictions: ['Halal'] }, MEAT],
    ['a typed vegan', { restrictions: ['vegano'] }, [...MEAT, 'Huevo', 'Miel', 'Merluza cruda']],
    [
      'a disliked food inside dishes',
      { dislikes: ['atún'] },
      ['Ensaladilla rusa', 'Ensalada mixta'],
    ],
    ['a disliked egg', { dislikes: ['huevo'] }, ['Huevo', 'Tortilla de patatas']],
  ])('leaves out %s', (_, prefs, forbidden) => {
    const given = reachable(prefs).map((f) => f.nameEs);
    expect(given.length).toBeGreaterThan(20);
    expect(given.filter((name) => forbidden.includes(name))).toEqual([]);
    const all = new Set(CATALOG.map((f) => f.nameEs));
    expect(forbidden.filter((name) => !all.has(name))).toEqual([]);
  });

  it('gives most of the catalog to a person without rules, and never alcohol', () => {
    const foods = reachable({});
    expect(foods.length).toBeGreaterThan(CATALOG.length * 0.85);
    expect(foods.filter((f) => f.containsAlcohol)).toEqual([]);
  });

  it('ranks everyday foods for each nutrient', () => {
    const top = (nutrient: CoachNutrient) =>
      coachFoodSearch(
        { nutrient },
        { catalog: CATALOG, prefs: OMNIVORE, flags: [], locale: 'es' },
      ).foods.map((f) => f.name);
    expect({
      protein: top('protein'),
      fiber: top('fiber'),
      carbs: top('carbs'),
    }).toMatchInlineSnapshot(`
      {
        "carbs": [
          "Arroz integral cocido",
          "Pasta cocida",
          "Pasta integral cocida",
          "Arroz blanco cocido",
          "Arroz basmati cocido",
          "Fideos de arroz secos",
          "Cuscús cocido",
          "Quinoa cocida",
        ],
        "fiber": [
          "Alubias blancas cocidas",
          "Alubias rojas cocidas",
          "Lentejas cocidas",
          "Garbanzos en conserva",
          "Pasta integral cocida",
          "Guisantes congelados",
          "Quinoa cocida",
          "Tempeh",
        ],
        "protein": [
          "Dorada cruda",
          "Carne de ternera para guisar cruda",
          "Pechuga de pollo cruda",
          "Carne picada de ternera magra cruda (5 % grasa)",
          "Bacalao fresco crudo",
          "Merluza cruda",
          "Lentejas cocidas",
          "Alubias rojas cocidas",
        ],
      }
    `);
  });
});
