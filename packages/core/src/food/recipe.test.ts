import {
  CATALOG_FOOD_FIELDS,
  type Food,
  type RecipeIngredient,
  type RecipeUpsertRequest,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  buildRecipe,
  checkRecipe,
  parseRecipeTotalField,
  recipeAsFood,
  recipeDraftInputs,
  recipeFromDraft,
  recipeInLocale,
  recipeIngredientPortion,
  recipeIsStale,
  recipeNutrition,
  recipeServings,
} from './recipe';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const food = (n: number, overrides: Partial<Food>): Food => ({
  ...CATALOG_FOOD_FIELDS,
  id: id(n),
  key: `k-${n}`,
  name: `Food ${n}`,
  per100g: { kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fiberG: null },
  servings: [],
  source: 'ciqual-2025',
  ...overrides,
});

const MILK = food(1, {
  name: 'Leche semidesnatada',
  unit: 'ml',
  density: 1.03,
  per100g: { kcal: 49.13, proteinG: 3.58, carbsG: 5.15, fatG: 1.61, fiberG: 0 },
  servings: [{ id: id(11), label: '1 vaso', grams: 250 }],
});
const BANANA = food(2, {
  name: 'Plátano',
  per100g: { kcal: 90, proteinG: 1.1, carbsG: 20, fatG: 0.3, fiberG: 2.6 },
  servings: [{ id: id(21), label: '1 plátano', grams: 120 }],
});
const POWDER = food(3, {
  name: 'Proteína en polvo',
  origin: 'manual',
  source: 'user',
  per100g: { kcal: 380, proteinG: 80, carbsG: 6, fatG: 5, fiberG: null },
});
const OIL = food(4, {
  name: 'Aceite de oliva',
  per100g: { kcal: 900, proteinG: 0, carbsG: 0, fatG: 100, fiberG: null },
});
const OTHER_RECIPE = food(5, {
  origin: 'recipe',
  source: 'user',
  recipe: { servings: 2, totalQuantity: null, ingredients: 3 },
});

const WATER = food(6, {
  name: 'Agua',
  unit: 'ml',
  density: 1,
  per100g: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
  servings: [{ id: id(61), label: '1 botella grande', grams: 1500 }],
});
const OATS = food(7, {
  name: 'Mis copos de avena',
  origin: 'manual',
  source: 'user',
  per100g: { kcal: 370, proteinG: 13, carbsG: 60, fatG: 7, fiberG: null },
});

const FOODS = new Map([MILK, BANANA, POWDER, OIL, OTHER_RECIPE, WATER, OATS].map((f) => [f.id, f]));

const shake = (overrides: Partial<RecipeUpsertRequest> = {}): RecipeUpsertRequest => ({
  name: 'Batido de proteínas',
  unit: 'ml',
  servings: 1,
  totalQuantity: null,
  ingredients: [
    { kind: 'food', id: id(101), foodId: MILK.id, portion: { kind: 'grams', grams: 300 } },
    {
      kind: 'food',
      id: id(102),
      foodId: BANANA.id,
      portion: { kind: 'serving', servingId: id(21), servings: 1 },
    },
    { kind: 'food', id: id(103), foodId: POWDER.id, portion: { kind: 'grams', grams: 30 } },
  ],
  servingIds: { one: id(201), whole: id(202) },
  locale: 'es',
  ...overrides,
});

const built = (request: RecipeUpsertRequest, kept = new Map<string, RecipeIngredient>()) => {
  const result = buildRecipe(id(900), request, FOODS, kept);
  if (!result.ok) throw new Error(result.error);
  return result;
};

describe('recipeNutrition (spec 020 AC10)', () => {
  it('sums the ingredients in the recipe unit and gives the values per 100 and per serving', () => {
    const { computation } = built(shake());
    // 300 ml of milk + 120 g of banana + 30 g of powder; no density for the last two: 1 g = 1 ml.
    expect(computation.ingredientSum).toBe(450);
    expect(computation.total).toBe(450);
    expect(computation.totals).toEqual({
      kcal: 369.39,
      proteinG: 36.06,
      carbsG: 41.25,
      fatG: 6.69,
      fiberG: 3.12,
    });
    expect(computation.per100).toEqual({
      kcal: 82.09,
      proteinG: 8.01,
      carbsG: 9.17,
      fatG: 1.49,
      fiberG: 0.69,
    });
    expect(computation.servingQuantity).toBe(450);
    expect(computation.perServing.kcal).toBeCloseTo(369.39, 0);
  });

  it('converts an ingredient in ml to grams with its density for a recipe in g', () => {
    const { computation } = built(shake({ unit: 'g' }));
    expect(computation.ingredientSum).toBe(459);
  });

  it('uses the final weight when given and splits it into servings', () => {
    const { computation } = built(shake({ unit: 'g', servings: 3, totalQuantity: 600 }));
    expect(computation.total).toBe(600);
    expect(computation.servingQuantity).toBe(200);
    expect(computation.per100.kcal).toBeCloseTo((369.39 / 600) * 100, 1);
  });

  it('works on bare parts: an ingredient in ml without density counts 1 ml as 1 g', () => {
    const c = recipeNutrition({
      unit: 'g',
      servings: 2,
      totalQuantity: null,
      parts: [
        { quantity: 200, unit: 'ml', density: null, nutrients: { ...MILK.per100g, kcal: 80 } },
        { quantity: 100, unit: 'g', density: null, nutrients: { ...BANANA.per100g, kcal: 90 } },
      ],
    });
    expect(c.ingredientSum).toBe(300);
    expect(c.per100.kcal).toBeCloseTo(56.67, 2);
    expect(c.servingQuantity).toBe(150);
  });

  it('leaves fiber null when no ingredient has it', () => {
    const { computation } = built(shake({ ingredients: [shake().ingredients[2]!], unit: 'g' }));
    expect(computation.per100.fiberG).toBeNull();
  });

  it('leaves fiber null when foods of unknown fiber bring over a quarter of the carbohydrates', () => {
    // The powder's unknown fiber is 1.8 of 41.25 g of carbohydrates: the known fiber stands (above).
    const withOats = shake({
      ingredients: [
        ...shake().ingredients,
        { kind: 'food', id: id(106), foodId: OATS.id, portion: { kind: 'grams', grams: 40 } },
      ],
    });
    const { computation } = built(withOats);
    // 24 g of carbohydrates of unknown fiber out of 65.25 g.
    expect(computation.totals.fiberG).toBeNull();
    expect(computation.per100.fiberG).toBeNull();
  });
});

describe('checkRecipe (spec 020 AC11, AC12)', () => {
  it('passes a plausible recipe without confirmation', () => {
    expect(checkRecipe(built(shake()).computation)).toEqual({
      problems: [],
      confirmTotal: false,
      confirmOil: false,
    });
  });

  it('blocks values per 100 beyond those of a food', () => {
    const oily = shake({
      unit: 'g',
      totalQuantity: 50,
      ingredients: [
        { kind: 'food', id: id(104), foodId: OIL.id, portion: { kind: 'grams', grams: 100 } },
      ],
    });
    expect(checkRecipe(built(oily).computation).problems).toContain('too_concentrated');
  });

  it('blocks a serving above the log limit, and one below a gram', () => {
    const big = shake({
      unit: 'g',
      ingredients: [1, 2].map((n) => ({
        kind: 'food' as const,
        id: id(110 + n),
        foodId: BANANA.id,
        portion: { kind: 'grams' as const, grams: 1500 },
      })),
    });
    expect(checkRecipe(built(big).computation).problems).toEqual(['serving_too_large']);
    const tiny = shake({ servings: 20, totalQuantity: 10 });
    expect(checkRecipe(built(tiny).computation).problems).toContain('serving_too_small');
  });

  it('asks before a final weight below half or above three times the ingredients', () => {
    expect(checkRecipe(built(shake({ totalQuantity: 200 })).computation).confirmTotal).toBe(true);
    expect(checkRecipe(built(shake({ totalQuantity: 1400 })).computation).confirmTotal).toBe(true);
    expect(checkRecipe(built(shake({ totalQuantity: 300 })).computation).confirmTotal).toBe(false);
    expect(checkRecipe(built(shake({ totalQuantity: 450 })).computation).confirmTotal).toBe(false);
  });

  it('asks whether all the oil is eaten when oils are over 15 % of the ingredients', () => {
    const fried = (oilGrams: number) =>
      shake({
        unit: 'g',
        ingredients: [
          { kind: 'food', id: id(101), foodId: BANANA.id, portion: { kind: 'grams', grams: 400 } },
          {
            kind: 'food',
            id: id(104),
            foodId: OIL.id,
            portion: { kind: 'grams', grams: oilGrams },
          },
        ],
      });
    expect(checkRecipe(built(fried(20)).computation).confirmOil).toBe(false);
    expect(built(fried(100)).computation.oilShare).toBeCloseTo(0.2, 3);
    expect(checkRecipe(built(fried(100)).computation).confirmOil).toBe(true);
  });
});

describe('recipeServings (spec 020 AC13)', () => {
  it('gives "1 ración" for a recipe of one serving', () => {
    expect(recipeServings(built(shake()).computation, 1, shake().servingIds)).toEqual([
      { id: id(201), labelEs: '1 ración', labelEn: '1 serving', grams: 450 },
    ]);
  });

  it('adds the whole recipe with more servings, when it can be logged at once', () => {
    const four = built(shake({ unit: 'g', servings: 4, totalQuantity: 900 })).computation;
    expect(recipeServings(four, 4, shake().servingIds)).toEqual([
      { id: id(201), labelEs: '1 ración', labelEn: '1 serving', grams: 225 },
      { id: id(202), labelEs: 'Receta entera', labelEn: 'Whole recipe', grams: 900 },
    ]);
    const pot = built(shake({ unit: 'g', servings: 4, totalQuantity: 3000 })).computation;
    expect(recipeServings(pot, 4, shake().servingIds).map((s) => s.labelEs)).toEqual(['1 ración']);
  });
});

describe('buildRecipe (spec 020 AC13, AC14, AC16)', () => {
  it('snapshots every ingredient from its food and portion, in order', () => {
    const { ingredients } = built(shake());
    expect(ingredients.map((i) => [i.label, i.quantity, i.unit, i.servingLabel])).toEqual([
      ['Leche semidesnatada', 300, 'ml', null],
      ['Plátano', 120, 'g', '1 plátano'],
      ['Proteína en polvo', 30, 'g', null],
    ]);
    expect(ingredients[0]!.nutrients.kcal).toBe(147.39);
    expect(ingredients[1]!).toMatchObject({ servingId: id(21), servings: 1, foodId: BANANA.id });
  });

  it('keeps a stored ingredient whose food is gone with its snapshot', () => {
    const gone: RecipeIngredient = {
      id: id(105),
      foodId: null,
      servingId: null,
      servings: null,
      servingLabel: null,
      quantity: 30,
      unit: 'g',
      label: 'Mi proteína',
      nutrients: { kcal: 114, proteinG: 24, carbsG: 1.8, fatG: 1.5, fiberG: null },
    };
    const request = shake({
      ingredients: [shake().ingredients[0]!, { kind: 'kept', id: id(105) }],
    });
    const { ingredients, computation } = built(request, new Map([[gone.id, gone]]));
    expect(ingredients[1]).toEqual(gone);
    expect(computation.ingredientSum).toBe(330);
  });

  it('computes a kept ingredient again while the user can still read its food', () => {
    const old: RecipeIngredient = {
      ...built(shake()).ingredients[2]!,
      nutrients: { kcal: 100, proteinG: 20, carbsG: 1, fatG: 1, fiberG: null },
    };
    const request = shake({ ingredients: [{ kind: 'kept', id: old.id }] });
    const { ingredients } = built(request, new Map([[old.id, old]]));
    expect(ingredients[0]).toMatchObject({ id: old.id, foodId: POWDER.id, quantity: 30 });
    expect(ingredients[0]!.nutrients.kcal).toBe(114);
    // Its serving gone, the quantity stays.
    const banana = built(shake()).ingredients[1]!;
    const noServing = new Map(FOODS).set(BANANA.id, { ...BANANA, servings: [] });
    const again = buildRecipe(
      id(900),
      shake({ ingredients: [{ kind: 'kept', id: banana.id }] }),
      noServing,
      new Map([[banana.id, banana]]),
    );
    expect(again).toMatchObject({
      ok: true,
      ingredients: [{ servingId: null, quantity: 120, nutrients: { kcal: 108 } }],
    });
  });

  it('refuses a portion beyond the log limit, as a log item does', () => {
    const bottles = shake({
      ingredients: [
        {
          kind: 'food',
          id: id(107),
          foodId: WATER.id,
          portion: { kind: 'serving', servingId: id(61), servings: 2 },
        },
      ],
    });
    expect(buildRecipe(id(900), bottles, FOODS, new Map())).toMatchObject({
      ok: false,
      error: 'portion_too_large',
      index: 0,
    });
  });

  it('refuses unknown foods, servings, kept ids and recipes as ingredients', () => {
    const one = (ingredient: RecipeUpsertRequest['ingredients'][number]) =>
      buildRecipe(id(900), shake({ ingredients: [ingredient] }), FOODS, new Map());
    expect(
      one({ kind: 'food', id: id(1), foodId: id(999), portion: { kind: 'grams', grams: 1 } }),
    ).toMatchObject({ ok: false, error: 'food_not_found' });
    expect(
      one({
        kind: 'food',
        id: id(1),
        foodId: OTHER_RECIPE.id,
        portion: { kind: 'grams', grams: 1 },
      }),
    ).toMatchObject({ ok: false, error: 'recipe_in_recipe' });
    expect(
      one({
        kind: 'food',
        id: id(1),
        foodId: BANANA.id,
        portion: { kind: 'serving', servingId: id(999), servings: 1 },
      }),
    ).toMatchObject({ ok: false, error: 'serving_not_found' });
    expect(one({ kind: 'kept', id: id(1) })).toMatchObject({ ok: false, error: 'kept_not_found' });
  });

  it('refuses the recipe itself as its ingredient', () => {
    const self = food(900, { origin: 'recipe', source: 'user' });
    const result = buildRecipe(
      id(900),
      shake({
        ingredients: [
          { kind: 'food', id: id(1), foodId: self.id, portion: { kind: 'grams', grams: 1 } },
        ],
      }),
      new Map([[self.id, self]]),
      new Map(),
    );
    expect(result).toMatchObject({ ok: false, error: 'recipe_in_recipe' });
  });

  it('refuses a dish variant, a catalog recipe, as an ingredient (spec 025 D24)', () => {
    const dish = food(901, { origin: 'dish', source: 'pt-dishes' });
    const result = buildRecipe(
      id(900),
      shake({
        ingredients: [
          { kind: 'food', id: id(1), foodId: dish.id, portion: { kind: 'grams', grams: 100 } },
        ],
      }),
      new Map([[dish.id, dish]]),
      new Map(),
    );
    expect(result).toMatchObject({ ok: false, error: 'recipe_in_recipe' });
  });
});

describe('recipeFromDraft (spec 020 AC10, AC17, AC18)', () => {
  it('previews picked foods and stored ingredients as the save will compute them', () => {
    const saved = built(shake()).ingredients;
    const draft = [
      {
        kind: 'food' as const,
        id: id(101),
        food: MILK,
        portion: { kind: 'grams' as const, grams: 300 },
      },
      { kind: 'stored' as const, id: saved[2]!.id, stored: saved[2]! },
    ];
    const request = shake({ ingredients: recipeDraftInputs(draft) });
    expect(request.ingredients).toEqual([
      { kind: 'food', id: id(101), foodId: MILK.id, portion: { kind: 'grams', grams: 300 } },
      { kind: 'kept', id: saved[2]!.id },
    ]);
    // The powder is not on the device: its snapshot counts.
    const offline = recipeFromDraft(id(900), request, draft, new Map());
    expect(offline).toMatchObject({ ok: true, computation: { ingredientSum: 330 } });
    // On the device and edited since: the new values (AC17).
    const edited = { ...POWDER, per100g: { ...POWDER.per100g, kcal: 400 } };
    const online = recipeFromDraft(id(900), request, draft, new Map([[POWDER.id, edited]]));
    expect(online.ok && online.ingredients[1]!.nutrients.kcal).toBe(120);
  });
});

describe('recipeAsFood (spec 020 AC13, AC18)', () => {
  it('is an own food of origin recipe with its values and servings in the locale', () => {
    const request = shake({ servings: 2 });
    const result = built(request);
    const asFood = recipeAsFood(id(900), request, result.computation, 'en');
    expect(asFood).toMatchObject({
      id: id(900),
      key: `user-${id(900)}`,
      name: 'Batido de proteínas',
      origin: 'recipe',
      source: 'user',
      unit: 'ml',
      density: null,
      recipe: { servings: 2, totalQuantity: null, ingredients: 3 },
      per100g: result.computation.per100,
    });
    expect(asFood.servings).toEqual([
      { id: id(201), label: '1 serving', grams: 225 },
      { id: id(202), label: 'Whole recipe', grams: 450 },
    ]);
  });
});

describe('recipeInLocale (spec 020 AC13)', () => {
  it('names the servings of a recipe in the locale and leaves other foods alone', () => {
    const request = shake({ servings: 2 });
    const asFood = recipeAsFood(id(900), request, built(request).computation, 'es');
    expect(recipeInLocale(asFood, 'en').servings.map((s) => s.label)).toEqual([
      '1 serving',
      'Whole recipe',
    ]);
    expect(recipeInLocale(MILK, 'en')).toBe(MILK);
  });
});

describe('recipeIsStale (spec 020 AC17)', () => {
  const stored = () => built(shake()).ingredients;

  it('is false while every food gives the same snapshot', () => {
    expect(recipeIsStale(stored(), FOODS)).toBe(false);
  });

  it('is true when a food changed by 0.5 kcal or more for its portion', () => {
    const edited = { ...POWDER, per100g: { ...POWDER.per100g, kcal: 400 } };
    expect(recipeIsStale(stored(), new Map(FOODS).set(POWDER.id, edited))).toBe(true);
    const slightly = { ...POWDER, per100g: { ...POWDER.per100g, kcal: 380.5 } };
    expect(recipeIsStale(stored(), new Map(FOODS).set(POWDER.id, slightly))).toBe(false);
  });

  it('is true when a correction moved 0.5 g or more between macros, with the same energy', () => {
    // 30 g of powder: 1 g of protein becomes 1 g of carbohydrates per 30 g (4 kcal each).
    const moved = { ...POWDER, per100g: { ...POWDER.per100g, proteinG: 76.67, carbsG: 9.33 } };
    expect(recipeIsStale(stored(), new Map(FOODS).set(POWDER.id, moved))).toBe(true);
    const slightly = { ...POWDER, per100g: { ...POWDER.per100g, proteinG: 79, carbsG: 7 } };
    expect(recipeIsStale(stored(), new Map(FOODS).set(POWDER.id, slightly))).toBe(false);
  });

  it('is true when the serving of an ingredient is gone', () => {
    const noServing = { ...BANANA, servings: [] };
    expect(recipeIsStale(stored(), new Map(FOODS).set(BANANA.id, noServing))).toBe(true);
  });

  it('ignores ingredients whose food is gone or unknown', () => {
    const withoutPowder = new Map(FOODS);
    withoutPowder.delete(POWDER.id);
    expect(recipeIsStale(stored(), withoutPowder)).toBe(false);
  });
});

describe('recipeIngredientPortion', () => {
  it('reopens an ingredient as entered: servings, or its quantity with its unit', () => {
    const [milk, banana] = built(shake()).ingredients;
    expect(recipeIngredientPortion(milk!)).toEqual({ kind: 'grams', grams: 300, unit: 'ml' });
    expect(recipeIngredientPortion(banana!)).toEqual({
      kind: 'serving',
      servingId: id(21),
      servings: 1,
    });
  });
});

describe('parseRecipeTotalField (spec 020 AC8)', () => {
  it('reads an empty field as no final weight and a number within 1–20000', () => {
    expect(parseRecipeTotalField('')).toEqual({ ok: true, total: null });
    expect(parseRecipeTotalField('850,5')).toEqual({ ok: true, total: 850.5 });
    expect(parseRecipeTotalField('0')).toEqual({ ok: false, error: 'too_small' });
    expect(parseRecipeTotalField('20001')).toEqual({ ok: false, error: 'too_big' });
    expect(parseRecipeTotalField('abc')).toEqual({ ok: false, error: 'invalid_number' });
  });
});
