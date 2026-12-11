import { describe, expect, it } from 'vitest';
import { DISH_COLUMNS, DISH_VARIANT_COLUMNS, parseDishes } from './parse';

const DISHES = DISH_COLUMNS.join(',');
const VARIANTS = DISH_VARIANT_COLUMNS.join(',');

describe('parseDishes (spec 025 AC1)', () => {
  it('reads a dish with its variants in the order of DISH_VARIANTS', () => {
    const result = parseDishes(
      `${DISHES}
tostadas,Tostadas con tomate,Toast with tomato,breakfast | mid_morning,omnivore | vegan,gluten,5,,"Tuesta el pan. | Ralla el tomate.","Toast the bread. | Grate the tomato."`,
      `${VARIANTS}
tostadas,light,c-pan 60 | b-tomate 125.5
tostadas,balanced,c-pan 80 | b-tomate 100`,
    );
    expect(result.errors).toEqual([]);
    expect(result.dishes).toEqual([
      {
        key: 'tostadas',
        nameEs: 'Tostadas con tomate',
        nameEn: 'Toast with tomato',
        mealTypes: ['breakfast', 'mid_morning'],
        diets: ['omnivore', 'vegan'],
        allergens: ['en:gluten'],
        prepMinutes: 5,
        pregnancyAvoid: false,
        stepsEs: ['Tuesta el pan.', 'Ralla el tomate.'],
        stepsEn: ['Toast the bread.', 'Grate the tomato.'],
        variants: [
          {
            variant: 'balanced',
            ingredients: [
              { foodKey: 'c-pan', quantity: 80 },
              { foodKey: 'b-tomate', quantity: 100 },
            ],
          },
          {
            variant: 'light',
            ingredients: [
              { foodKey: 'c-pan', quantity: 60 },
              { foodKey: 'b-tomate', quantity: 125.5 },
            ],
          },
        ],
      },
    ]);
  });

  it('reports invalid dishes and variants, and keeps the valid ones', () => {
    const result = parseDishes(
      `${DISHES}
ok,A,A,lunch,omnivore,,20,yes,Paso.,Step.
Bad Key,A,A,lunch,omnivore,,20,,Paso.,Step.
ok,B,B,lunch,omnivore,,20,,Paso.,Step.
other,A,A,other,omnivore,,20,,Paso.,Step.
diet,A,A,lunch,carnivore,,20,,Paso.,Step.
allergen,A,A,lunch,omnivore,kiwi,20,,Paso.,Step.
time,A,A,lunch,omnivore,,0,,Paso.,Step.
steps,A,A,lunch,omnivore,,20,,Paso. | Otro.,Step.
preg,A,A,lunch,omnivore,,20,no,Paso.,Step.`,
      `${VARIANTS}
ok,balanced,b-tomate 100
ok,balanced,b-tomate 100
nope,balanced,b-tomate 100
ok,tiny,b-tomate 100
ok,light,b-tomate
ok,energy,b-tomate 0
ok,high_protein,b-tomate 10 | b-tomate 20`,
    );
    expect(result.dishes.map((d) => [d.key, d.pregnancyAvoid, d.variants.length])).toEqual([
      ['ok', true, 1],
    ]);
    expect(result.errors.map((e) => `${e.file}:${e.line} ${e.reason}`)).toEqual([
      'dishes:3 Bad Key: key must be kebab-case ASCII',
      'dishes:4 ok: duplicate key',
      'dishes:5 other: unknown meal type "other"',
      'dishes:6 diet: unknown diet "carnivore"',
      'dishes:7 allergen: unknown allergen "kiwi"',
      'dishes:8 time: prep_minutes must be 1–240',
      'dishes:9 steps: steps_es and steps_en must list the same number of steps',
      'dishes:10 preg: pregnancy_avoid must be yes or empty',
      'variants:3 ok/balanced: repeated variant',
      'variants:4 nope/balanced: unknown dish',
      'variants:5 ok/tiny: unknown variant "tiny"',
      'variants:6 ok/light: ingredient must be "food-key quantity": "b-tomate"',
      'variants:7 ok/energy: quantity out of range: "b-tomate 0"',
      'variants:8 ok/high_protein: repeated ingredient "b-tomate"',
    ]);
  });

  it('rejects files with another header', () => {
    const result = parseDishes('key,name\n', 'dish,variant\n');
    expect(result.dishes).toEqual([]);
    expect(result.errors.map((e) => e.file)).toEqual(['dishes', 'variants']);
  });
});
