import type { Exercise } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { coachExerciseSearch, type CoachExerciseSearchInput } from './exercises';
import { coachFoodSearch, type CoachFoodEntry, type CoachFoodSearchInput } from './foods';
import { coachOffered } from './offered';

describe('coachOffered (AC4)', () => {
  it('leaves an eating-disorder signal and a pregnancy to the assistant', () => {
    expect(coachOffered([])).toBe(true);
    expect(coachOffered(['teen_limited', 'injury', 'medical_condition', 'low_bmi'])).toBe(true);
    expect(coachOffered(['ed_soft_stop'])).toBe(false);
    expect(coachOffered(['injury', 'pregnancy'])).toBe(false);
  });
});

const food = (nameEs: string, over: Partial<CoachFoodEntry> = {}): CoachFoodEntry => ({
  id: nameEs,
  origin: 'catalog',
  nameEs,
  nameEn: `${nameEs} (en)`,
  synonymsEs: [],
  popularity: 5,
  per100g: { kcal: 100, proteinG: 10, carbsG: 14, fatG: 1, fiberG: 4 },
  unit: 'g',
  servings: [{ label: '1 ración (200 g)', grams: 200 }],
  allergens: [],
  allergensCurated: true,
  dietOrigin: 'plant',
  containsAlcohol: false,
  ...over,
});
const LENTILS = food('Lentejas cocidas');
const CHICKEN = food('Pechuga de pollo', {
  dietOrigin: 'meat',
  per100g: { kcal: 110, proteinG: 23, carbsG: 0, fatG: 2, fiberG: 0 },
});
const HAKE = food('Merluza', {
  dietOrigin: 'fish',
  allergens: ['en:fish'],
  per100g: { kcal: 80, proteinG: 17, carbsG: 0, fatG: 1, fiberG: 0 },
});
const YOGURT = food('Yogur natural', { dietOrigin: 'dairy_egg', allergens: ['en:milk'] });
const SALAD = food('Ensalada mixta', {
  allergensCurated: false,
  dietOrigin: null,
  synonymsEs: ['ensalada con atún'],
});
const BEER = food('Cerveza', { containsAlcohol: true });
const FOODS = [LENTILS, CHICKEN, HAKE, YOGURT, SALAD, BEER];

const foods = (
  request: Parameters<typeof coachFoodSearch>[0],
  prefs: Partial<NonNullable<CoachFoodSearchInput['prefs']>> = {},
  over: Partial<CoachFoodSearchInput> = {},
) =>
  coachFoodSearch(request, {
    catalog: FOODS,
    prefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [], ...prefs },
    flags: [],
    locale: 'es',
    ...over,
  });
const names = (result: { foods: { name: string }[] }) => result.foods.map((f) => f.name);

describe('coachFoodSearch (AC8)', () => {
  it('ranks by what a serving has, curated foods only, with the values computed', () => {
    const result = foods({ nutrient: 'protein' });
    expect(names(result)).toEqual([
      'Pechuga de pollo',
      'Merluza',
      'Lentejas cocidas',
      'Yogur natural',
    ]);
    expect(result.foods[0]!.serving).toMatchObject({ quantity: 200, nutrients: { proteinG: 46 } });
    expect(names(foods({ nutrient: 'carbs' }))).toEqual(['Lentejas cocidas', 'Yogur natural']);
  });

  it('finds by name in the locale', () => {
    expect(names(foods({ query: 'ensalada' }))).toEqual(['Ensalada mixta']);
    expect(names(foods({ query: 'merluza' }, {}, { locale: 'en' }))).toEqual(['Merluza (en)']);
  });

  it('never gives alcohol, nor a food of the user or a brand', () => {
    expect(names(foods({ query: 'cerveza' }))).toEqual([]);
    const catalog = [{ ...LENTILS, origin: 'manual' as const }];
    expect(names(foods({ query: 'lentejas' }, {}, { catalog }))).toEqual([]);
  });

  it('with an allergy or a diet gives only curated foods that fit', () => {
    expect(names(foods({ query: 'ensalada' }, { allergies: ['huevo'] }))).toEqual([]);
    expect(names(foods({ query: 'yogur' }, { allergies: ['lactosa'] }))).toEqual([]);
    expect(names(foods({ nutrient: 'protein' }, { dietType: 'vegan' }))).toEqual([
      'Lentejas cocidas',
    ]);
    expect(names(foods({ query: 'lentejas' }, { allergies: ['lentejas'] }))).toEqual([]);
  });

  it('leaves out a dislike, also by synonym, and a whole disliked group', () => {
    expect(names(foods({ query: 'ensalada' }, { dislikes: ['atún'] }))).toEqual([]);
    expect(names(foods({ nutrient: 'protein' }, { dislikes: ['pescado'] }))).not.toContain(
      'Merluza',
    );
  });

  it('reads the typed restrictions as rules', () => {
    expect(names(foods({ query: 'yogur' }, { restrictions: ['sin lactosa'] }))).toEqual([]);
    expect(names(foods({ query: 'pollo' }, { restrictions: ['halal'] }))).toEqual([]);
  });

  it('gives nothing without known preferences, and says what it could only check by name', () => {
    expect(foods({ query: 'lentejas' }, {}, { prefs: null }).status).toBe('not_available');
    expect(foods({ query: 'lentejas' }).unchecked).toBe(false);
    expect(foods({ query: 'lentejas' }, { allergies: ['cítricos'] }).unchecked).toBe(true);
    expect(foods({ query: 'lentejas' }, { dietType: 'other' }).unchecked).toBe(true);
  });

  it('never gives an energy drink to a minor or with a medical condition', () => {
    const catalog = [food('Bebida energética', { allergensCurated: false, dietOrigin: null })];
    const ask = (flags: CoachFoodSearchInput['flags']) =>
      names(foods({ query: 'bebida energética' }, {}, { catalog, flags }));
    expect(ask([])).toHaveLength(1);
    expect(ask(['teen_limited'])).toEqual([]);
    expect(ask(['medical_condition'])).toEqual([]);
  });

  it('ranks nothing with a medical condition; a name still works', () => {
    const over = { flags: ['medical_condition' as const] };
    for (const nutrient of ['protein', 'fiber', 'carbs'] as const) {
      expect(foods({ nutrient }, {}, over).status).toBe('not_available');
    }
    expect(names(foods({ query: 'lentejas' }, {}, over))).toEqual(['Lentejas cocidas']);
  });
});

const exercise = (key: string, over: Partial<Exercise> = {}): Exercise => ({
  id: key,
  key,
  origin: 'catalog',
  nameEs: key,
  nameEn: `${key} en`,
  synonymsEs: [],
  synonymsEn: [],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['quads'],
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas: [],
  popularity: 5,
  source: null,
  ...over,
});
const EXERCISES = [
  exercise('sentadilla', { loadAreas: ['knee'], popularity: 9 }),
  exercise('prensa', { equipment: ['machine'], primaryMuscles: ['quads', 'glutes'] }),
  exercise('puente', { equipment: ['bodyweight'], primaryMuscles: ['glutes'] }),
  exercise('bicicleta', { category: 'cardio' }),
  exercise('mi invento', { origin: 'user', key: null }),
];
const exercises = (
  request: Parameters<typeof coachExerciseSearch>[0],
  over: Partial<CoachExerciseSearchInput> = {},
) =>
  coachExerciseSearch(request, {
    catalog: EXERCISES,
    flags: [],
    injuryAreas: [],
    equipmentAccess: null,
    linkedTrainer: false,
    locale: 'es',
    ...over,
  });
const keys = (result: { exercises: { id: string }[] }) => result.exercises.map((e) => e.id);

describe('coachExerciseSearch (AC9)', () => {
  it('finds by muscle, catalog only and no cardio', () => {
    expect(keys(exercises({ muscle: 'quads' }))).toEqual(['sentadilla', 'prensa']);
    expect(keys(exercises({ query: 'mi invento' }))).toEqual([]);
  });

  it('follows the equipment and the injured areas', () => {
    expect(keys(exercises({ muscle: 'glutes' }, { equipmentAccess: 'bodyweight' }))).toEqual([
      'puente',
    ]);
    const knee = { flags: ['injury' as const], injuryAreas: ['knee' as const] };
    expect(keys(exercises({ muscle: 'quads' }, knee))).toEqual(['prensa']);
  });

  it('replaces an exercise, even one that is not allowed or is the user’s own', () => {
    const knee = { flags: ['injury' as const], injuryAreas: ['knee' as const] };
    expect(keys(exercises({ alternativeTo: 'sentadilla' }, knee))).toEqual(['prensa']);
    expect(keys(exercises({ alternativeTo: 'mi invento' }))).toEqual(['sentadilla', 'prensa']);
    expect(exercises({ alternativeTo: 'curling' }).status).toBe('not_found');
  });

  it('offers none with an injury without areas or a linked trainer', () => {
    expect(exercises({ muscle: 'quads' }, { flags: ['injury'] }).status).toBe('not_available');
    expect(exercises({ muscle: 'quads' }, { linkedTrainer: true }).status).toBe('not_available');
  });
});
