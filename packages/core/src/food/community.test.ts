import { describe, expect, it } from 'vitest';
import {
  aliasFieldProblem,
  aliasKey,
  aliasProblems,
  bayesianRating,
  canPublishAgain,
  communityFilterCount,
  communityRecipeAllergens,
  communityRecipeDiets,
  communitySteps,
  communityTextProblems,
  declaredDietFits,
  defaultCommunityDiet,
  matchesCommunityFilters,
  nextAliasChange,
  parsePublicationForm,
  publicationProblem,
  ratingMean,
  recipeBenefits,
  sortCommunityRecipes,
  statusAfterReport,
  userAllergensIn,
  visibleBenefits,
  type CommunityIngredientFacts,
  type FilterableRecipe,
} from './community';

const serving = (kcal: number, proteinG: number, carbsG: number, fatG: number) => ({
  kcal,
  proteinG,
  carbsG,
  fatG,
});

describe('recipeBenefits (spec 026 AC6, Assumptions)', () => {
  it('is high in protein from 20 % of the kcal and 15 g a serving', () => {
    expect(recipeBenefits(serving(400, 20, 40, 10))).toContain('high_protein');
    expect(recipeBenefits(serving(400, 19.9, 40, 10))).not.toContain('high_protein');
  });

  it('needs 15 g of protein a serving even above 20 % of the kcal', () => {
    // 14 g × 4 = 56 kcal of 200: 28 %, but under 15 g.
    expect(recipeBenefits(serving(200, 14, 20, 5))).not.toContain('high_protein');
    expect(recipeBenefits(serving(300, 15, 30, 10))).toContain('high_protein');
  });

  it('is high in carbohydrate from 55 % of the kcal', () => {
    expect(recipeBenefits(serving(400, 10, 55, 8))).toContain('high_carb');
    expect(recipeBenefits(serving(400, 10, 54.9, 8))).not.toContain('high_carb');
  });

  it('is high in fat from 40 % of the kcal', () => {
    // 40 % of 450 kcal is 180 kcal: 20 g of fat.
    expect(recipeBenefits(serving(450, 10, 30, 20))).toContain('high_fat');
    expect(recipeBenefits(serving(450, 10, 30, 19.9))).not.toContain('high_fat');
  });

  it('is "Hasta 400 kcal por ración" up to 400 kcal included', () => {
    expect(recipeBenefits(serving(400, 10, 50, 10))).toContain('up_to_400_kcal');
    expect(recipeBenefits(serving(400.1, 10, 50, 10))).not.toContain('up_to_400_kcal');
  });

  it('gives no share of zero kcal', () => {
    expect(recipeBenefits(serving(0, 0, 0, 0))).toEqual(['up_to_400_kcal']);
  });

  it('lists the benefits in their order', () => {
    expect(recipeBenefits(serving(380, 30, 20, 20))).toEqual([
      'high_protein',
      'high_fat',
      'up_to_400_kcal',
    ]);
  });
});

describe('valuesImplausible (domain review)', () => {
  it('flags macros that bring more energy than the kcal allow', () => {
    expect(recipeBenefits(serving(20, 50, 0, 0))).toEqual([]);
    expect(recipeBenefits(serving(400, 30, 20, 20))).toContain('high_protein');
  });
});

describe('visibleBenefits (AC14)', () => {
  it('drops "Hasta 400 kcal por ración" under ed_soft_stop', () => {
    expect(visibleBenefits(['high_protein', 'up_to_400_kcal'], ['ed_soft_stop'])).toEqual([
      'high_protein',
    ]);
    expect(visibleBenefits(['up_to_400_kcal'], ['teen_limited'])).toEqual([]);
    expect(visibleBenefits(['up_to_400_kcal'], ['low_bmi'])).toEqual([]);
    expect(visibleBenefits(['high_protein', 'up_to_400_kcal'], [])).toEqual([
      'high_protein',
      'up_to_400_kcal',
    ]);
  });
});

describe('bayesianRating and ratingMean (AC10)', () => {
  it('returns (5 × 3.5 + sum) / (5 + n)', () => {
    expect(bayesianRating(0, 0)).toBe(3.5);
    expect(bayesianRating(5, 1)).toBeCloseTo(22.5 / 6, 10);
    expect(bayesianRating(92, 20)).toBeCloseTo(109.5 / 25, 10);
  });

  it('puts one 5 below twenty ratings averaging 4.6', () => {
    expect(bayesianRating(5, 1)).toBeLessThan(bayesianRating(92, 20));
  });

  it('shows the mean to one decimal, null without ratings', () => {
    expect(ratingMean(0, 0)).toBeNull();
    expect(ratingMean(14, 3)).toBe(4.7);
    expect(ratingMean(9, 2)).toBe(4.5);
  });
});

describe('aliasKey (D5)', () => {
  it('ignores case and accents', () => {
    expect(aliasKey('José.Luis')).toBe('jose.luis');
    expect(aliasKey(' ÑANDÚ ')).toBe('nandu');
    expect(aliasKey('Cocina_ana')).toBe(aliasKey('cocina_Aná'));
  });
});

describe('communityTextProblems (AC2)', () => {
  it('accepts a recipe text with quantities, temperatures and times', () => {
    expect(
      communityTextProblems(
        'Purgar las almejas 2 horas. Hornear a 180 ºC 25-30 min con 200 g de queso y 1,5 l de caldo.',
      ),
    ).toEqual([]);
  });

  it.each([
    'Escríbeme a ana@correo.es',
    'Más en https://example.com',
    'Visita www.cocina.es',
    'Mi blog: recetasdeana.com',
    'Pídela al 612 345 678',
    'Llama al +34 612345678',
    'Sígueme en @cocina.ana',
    'Más recetas en mi Instagram',
    'Escríbeme por WhatsApp',
  ])('finds contact details in "%s"', (text) => {
    expect(communityTextProblems(text)).toEqual(['contact_details']);
  });

  it.each([
    'Picar la cebolla.Es mejor fina',
    'Hornear @180ºC',
    'Para no saltarse comidas, prepárala el domingo',
    'Dejar de comer carne es fácil con esta receta',
    'El efecto laxante de las ciruelas',
    'Panchitos de Kike',
  ])('accepts ordinary cooking text: "%s"', (text) => {
    expect(communityTextProblems(text)).toEqual([]);
  });

  it('reads letters written as digits', () => {
    expect(communityTextProblems('pr0ana')).toEqual(['disordered_eating']);
    expect(communityTextProblems('th1nsp0 bowl')).toEqual(['disordered_eating']);
  });

  it('does not take a date or a short number for a phone', () => {
    expect(communityTextProblems('Receta de 2026-12-15, para 4 personas, 1200 g')).toEqual([]);
  });

  it('finds an offensive word, whatever its case and accents', () => {
    expect(communityTextProblems('Una receta para MARICÓN')).toEqual(['offensive']);
    expect(communityTextProblems('fucking good chili')).toEqual(['offensive']);
  });

  it('does not refuse words that hold an offensive one', () => {
    expect(communityTextProblems('Brazo de gitano, cono de helado y pasta spicy')).toEqual([]);
  });

  it.each([
    'Receta pro-ana para el verano',
    'Ideal para un ayuno extremo',
    'Thinspo bowl',
    'Truco: tomar laxantes después',
    'Ayuno seco de 3 días',
    'Pastillas para adelgazar',
    'Perfect to starve yourself',
  ])('finds a term that promotes disordered eating in "%s"', (text) => {
    expect(communityTextProblems(text)).toEqual(['disordered_eating']);
  });

  it('lists each problem once, in order', () => {
    expect(communityTextProblems('pro ana, proana, puta, ana@correo.es y otra@correo.es')).toEqual([
      'contact_details',
      'offensive',
      'disordered_eating',
    ]);
  });
});

describe('aliasProblems (AC1, AC2)', () => {
  it('accepts an ordinary alias', () => {
    expect(aliasProblems('cocina.ana')).toEqual([]);
    expect(aliasProblems('Ñandú_92')).toEqual([]);
  });

  it('refuses an alias that looks like the app or its staff', () => {
    expect(aliasProblems('Admin')).toEqual(['reserved']);
    expect(aliasProblems('soporte_app')).toEqual(['reserved']);
    expect(aliasProblems('Personal-Trainer')).toEqual(['reserved']);
    expect(aliasProblems('moderador.ana')).toEqual(['reserved']);
    expect(aliasProblems('dra.ana')).toEqual(['reserved']);
    expect(aliasProblems('nutricionista_ana')).toEqual(['reserved']);
  });

  it('does not reserve a word that only holds a title', () => {
    expect(aliasProblems('doctorpizza')).toEqual([]);
  });

  it('screens an alias as a text', () => {
    expect(aliasProblems('ana.instagram')).toEqual(['contact_details']);
    expect(aliasProblems('ana612345678')).toEqual(['contact_details']);
    expect(aliasProblems('recetas.com')).toEqual(['contact_details']);
    expect(aliasProblems('thinspo_girl')).toEqual(['disordered_eating']);
    expect(aliasProblems('ana_mia')).toEqual(['disordered_eating']);
  });
});

describe('aliasFieldProblem (AC1, AC2)', () => {
  it('accepts a valid alias, spaces around it ignored', () => {
    expect(aliasFieldProblem(' cocina.ana ')).toBeNull();
  });

  it('asks for 3 to 24 letters, digits, ".", "_" or "-"', () => {
    expect(aliasFieldProblem('ab')).toBe('alias_format');
    expect(aliasFieldProblem('a'.repeat(25))).toBe('alias_format');
    expect(aliasFieldProblem('ana cocina')).toBe('alias_format');
    expect(aliasFieldProblem('ana@cocina')).toBe('alias_format');
  });

  it('gives the first screening problem of a well-formed alias', () => {
    expect(aliasFieldProblem('Admin')).toBe('reserved');
    expect(aliasFieldProblem('ana_mia')).toBe('disordered_eating');
  });
});

describe('nextAliasChange (Assumptions: once every 30 days)', () => {
  const now = new Date('2026-12-15T10:00:00Z');

  it('allows a change without an earlier one or after 30 days', () => {
    expect(nextAliasChange(null, now)).toBeNull();
    expect(nextAliasChange(new Date('2026-11-15T10:00:00Z'), now)).toBeNull();
  });

  it('gives the date of the next change within 30 days', () => {
    expect(nextAliasChange(new Date('2026-12-01T09:00:00Z'), now)).toEqual(
      new Date('2026-12-31T09:00:00Z'),
    );
  });
});

describe('statusAfterReport (AC12)', () => {
  it('sends a published recipe to review at the third open report', () => {
    expect(statusAfterReport('published', 2)).toBe('published');
    expect(statusAfterReport('published', 3)).toBe('in_review');
    expect(statusAfterReport('published', 4)).toBe('in_review');
  });

  it('leaves a recipe in review or removed as it is', () => {
    expect(statusAfterReport('in_review', 5)).toBe('in_review');
    expect(statusAfterReport('removed', 3)).toBe('removed');
  });
});

describe('publicationProblem and canPublishAgain (AC1, AC13)', () => {
  const oil = { kcal: 88.4, proteinG: 0, carbsG: 0, fatG: 10 };
  const rice = { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3 };

  it('needs two ingredients, none of them deleted', () => {
    expect(publicationProblem([{ foodId: 'a', nutrients: rice }])).toBe('too_few_ingredients');
    expect(
      publicationProblem([
        { foodId: 'a', nutrients: rice },
        { foodId: null, nutrients: oil },
      ]),
    ).toBe('deleted_ingredient');
    expect(
      publicationProblem([
        { foodId: 'a', nutrients: rice },
        { foodId: 'b', nutrients: oil },
      ]),
    ).toBeNull();
  });

  it('refuses an ingredient whose macros bring more energy than its kcal (domain review)', () => {
    // 50 g of protein is 200 kcal, not 20.
    const fake = { kcal: 20, proteinG: 50, carbsG: 0, fatG: 0 };
    expect(
      publicationProblem([
        { foodId: 'a', nutrients: rice },
        { foodId: 'b', nutrients: fake },
      ]),
    ).toBe('implausible_values');
  });

  it('publishes a removed recipe again only after a change (D7)', () => {
    const removedAt = new Date('2026-12-10T10:00:00Z');
    expect(
      canPublishAgain({
        removedAt,
        recipeUpdatedAt: new Date('2026-12-09T00:00:00Z'),
        textsChanged: false,
      }),
    ).toBe(false);
    expect(
      canPublishAgain({
        removedAt,
        recipeUpdatedAt: new Date('2026-12-11T00:00:00Z'),
        textsChanged: false,
      }),
    ).toBe(true);
    expect(
      canPublishAgain({
        removedAt,
        recipeUpdatedAt: new Date('2026-12-09T00:00:00Z'),
        textsChanged: true,
      }),
    ).toBe(true);
  });
});

describe('declaredDietFits (Assumptions, D2)', () => {
  it('refuses vegetarian with meat or fish, vegan with anything but plant', () => {
    expect(declaredDietFits('vegetarian', ['plant', 'dairy_egg'])).toBe(true);
    expect(declaredDietFits('vegetarian', ['plant', 'fish'])).toBe(false);
    expect(declaredDietFits('vegetarian', ['meat'])).toBe(false);
    expect(declaredDietFits('vegan', ['plant'])).toBe(true);
    expect(declaredDietFits('vegan', ['plant', 'dairy_egg'])).toBe(false);
    expect(declaredDietFits('vegan', [])).toBe(true);
  });
});

const ingredient = (
  name: string,
  curatedAllergens: CommunityIngredientFacts['curatedAllergens'],
  dietOrigin: CommunityIngredientFacts['dietOrigin'],
): CommunityIngredientFacts => ({ names: [name], curatedAllergens, dietOrigin });

describe('communityRecipeAllergens (AC7)', () => {
  it('joins the curated tags and what the names say', () => {
    const result = communityRecipeAllergens(
      ['Pasta con nata'],
      [
        ingredient('Pasta seca', ['en:gluten'], 'plant'),
        ingredient('Nata para cocinar', [], 'dairy_egg'),
      ],
    );
    expect(result).toEqual({ allergens: ['en:gluten', 'en:milk'], unchecked: false });
  });

  it('is unchecked when an ingredient has no curated tags', () => {
    const result = communityRecipeAllergens(
      ['Receta de la abuela'],
      [
        ingredient('Harina de trigo', ['en:gluten'], 'plant'),
        ingredient('Mi mezcla secreta', null, null),
      ],
    );
    expect(result.unchecked).toBe(true);
    expect(result.allergens).toEqual(['en:gluten']);
  });

  it('reads the description and the steps too (domain review)', () => {
    const result = communityRecipeAllergens(
      ['Ensalada de lentejas', 'Servir con nueces picadas', 'Aliñar con salsa de soja'],
      [ingredient('Lentejas', [], 'plant'), ingredient('Tomate', [], 'plant')],
    );
    expect(result).toEqual({
      allergens: ['en:gluten', 'en:soybeans', 'en:nuts'],
      unchecked: false,
    });
  });
});

describe('userAllergensIn (AC7)', () => {
  const recipe = {
    allergens: ['en:milk' as const],
    names: ['Batido de kiwi', 'Leche entera', 'Kiwi'],
  };

  it('gives the user allergens it holds, as tags and as the words typed', () => {
    expect(userAllergensIn(recipe, ['lactosa', 'kiwi'])).toEqual(['en:milk', 'kiwi']);
  });

  it('is empty without allergies or without a match', () => {
    expect(userAllergensIn(recipe, [])).toEqual([]);
    expect(userAllergensIn(recipe, ['cacahuete'])).toEqual([]);
  });
});

describe('communityRecipeDiets (AC6, Assumptions)', () => {
  it('reads the diets from curated origins when every ingredient has one', () => {
    expect(
      communityRecipeDiets(
        [ingredient('Lentejas', [], 'plant'), ingredient('Huevo', ['en:eggs'], 'dairy_egg')],
        null,
      ),
    ).toEqual({ diets: ['omnivore', 'pescatarian', 'vegetarian'], byAuthor: false });
  });

  it('trusts no diet of a recipe by a stranger on its names alone (domain review)', () => {
    expect(
      communityRecipeDiets(
        [ingredient('Lentejas', [], 'plant'), ingredient('Mi caldo', null, null)],
        null,
      ),
    ).toEqual({ diets: ['omnivore'], byAuthor: false });
  });

  it('takes the declared diet "según su autor" when an ingredient is unchecked', () => {
    expect(
      communityRecipeDiets(
        [ingredient('Lentejas', [], 'plant'), ingredient('Mi caldo', null, null)],
        'vegan',
      ),
    ).toEqual({ diets: ['omnivore', 'pescatarian', 'vegetarian', 'vegan'], byAuthor: true });
  });

  it('keeps of the declaration only what the names allow', () => {
    expect(
      communityRecipeDiets(
        [ingredient('Lentejas', [], 'plant'), ingredient('Queso de cabra', null, null)],
        'vegan',
      ),
    ).toEqual({ diets: ['omnivore', 'pescatarian', 'vegetarian'], byAuthor: true });
  });

  it('keeps the checked diets when every ingredient is curated', () => {
    expect(
      communityRecipeDiets(
        [ingredient('Lentejas', [], 'plant'), ingredient('Queso', ['en:milk'], 'dairy_egg')],
        'vegetarian',
      ),
    ).toEqual({ diets: ['omnivore', 'pescatarian', 'vegetarian'], byAuthor: false });
  });
});

describe('communitySteps', () => {
  it('splits the steps by line, without empty lines or typed numbers', () => {
    expect(communitySteps('1. Cortar la cebolla\n\n2) Sofreír\n- Servir  ')).toEqual([
      'Cortar la cebolla',
      'Sofreír',
      'Servir',
    ]);
    expect(communitySteps(null)).toEqual([]);
  });

  it('keeps a quantity at the start of a step', () => {
    expect(communitySteps('250-300 g de harina\n1.5 l de caldo')).toEqual([
      '250-300 g de harina',
      '1.5 l de caldo',
    ]);
  });
});

const recipe = (over: Partial<FilterableRecipe> = {}): FilterableRecipe => ({
  name: 'Pollo al curry',
  benefits: ['high_protein'],
  rating: { sum: 0, count: 0 },
  mealTypes: ['lunch', 'dinner'],
  diets: ['omnivore'],
  ...over,
});

describe('matchesCommunityFilters (AC5, AC6)', () => {
  it('finds every word of the search at the start of a word of the name', () => {
    expect(matchesCommunityFilters(recipe(), { query: 'pollo cur' })).toBe(true);
    expect(matchesCommunityFilters(recipe(), { query: 'Póllo' })).toBe(true);
    expect(matchesCommunityFilters(recipe(), { query: 'ternera' })).toBe(false);
  });

  it('needs every benefit chosen', () => {
    expect(matchesCommunityFilters(recipe(), { benefits: ['high_protein'] })).toBe(true);
    expect(
      matchesCommunityFilters(recipe(), { benefits: ['high_protein', 'up_to_400_kcal'] }),
    ).toBe(false);
  });

  it('counts the stars only from three ratings', () => {
    expect(
      matchesCommunityFilters(recipe({ rating: { sum: 10, count: 2 } }), { minStars: 4 }),
    ).toBe(false);
    expect(
      matchesCommunityFilters(recipe({ rating: { sum: 14, count: 3 } }), { minStars: 4.5 }),
    ).toBe(true);
    expect(
      matchesCommunityFilters(recipe({ rating: { sum: 13, count: 3 } }), { minStars: 4.5 }),
    ).toBe(false);
  });

  it('filters by meal and diet', () => {
    expect(matchesCommunityFilters(recipe(), { mealType: 'dinner' })).toBe(true);
    expect(matchesCommunityFilters(recipe(), { mealType: 'breakfast' })).toBe(false);
    expect(matchesCommunityFilters(recipe(), { diet: 'omnivore' })).toBe(true);
    expect(matchesCommunityFilters(recipe(), { diet: 'vegetarian' })).toBe(false);
  });
});

describe('defaultCommunityDiet (AC6)', () => {
  it('starts the diet filter on the profile’s diet', () => {
    expect(defaultCommunityDiet('vegetarian')).toBe('vegetarian');
    expect(defaultCommunityDiet('vegan')).toBe('vegan');
    expect(defaultCommunityDiet('pescatarian')).toBe('pescatarian');
  });

  it('sets no diet for an omnivore (every recipe fits), "otra" or no profile diet', () => {
    expect(defaultCommunityDiet('omnivore')).toBeUndefined();
    expect(defaultCommunityDiet('other')).toBeUndefined();
    expect(defaultCommunityDiet(null)).toBeUndefined();
  });
});

describe('communityFilterCount', () => {
  it('counts each benefit, the stars, the meal and the diet, never the search', () => {
    expect(communityFilterCount({})).toBe(0);
    expect(communityFilterCount({ query: 'pollo', benefits: [] })).toBe(0);
    expect(
      communityFilterCount({
        benefits: ['high_protein', 'up_to_400_kcal'],
        minStars: 4,
        mealType: 'dinner',
        diet: 'vegan',
      }),
    ).toBe(5);
  });
});

describe('sortCommunityRecipes (AC6, AC10)', () => {
  const entry = (
    id: string,
    sum: number,
    count: number,
    saveCount: number,
    publishedAt: string,
  ) => ({
    id,
    name: id,
    rating: { sum, count },
    saveCount,
    publishedAt,
  });
  const list = [
    entry('one-five', 5, 1, 9, '2026-12-10T10:00:00Z'),
    entry('twenty', 92, 20, 1, '2026-12-01T10:00:00Z'),
    entry('new', 0, 0, 0, '2026-12-14T10:00:00Z'),
  ];

  it('orders "Mejor valoradas" by the Bayesian mean', () => {
    expect(sortCommunityRecipes(list, 'top_rated').map((r) => r.id)).toEqual([
      'twenty',
      'one-five',
      'new',
    ]);
  });

  it('orders "Más recientes" by publication, newest first', () => {
    expect(sortCommunityRecipes(list, 'newest').map((r) => r.id)).toEqual([
      'new',
      'one-five',
      'twenty',
    ]);
  });

  it('orders "Más guardadas" by saves', () => {
    expect(sortCommunityRecipes(list, 'most_saved').map((r) => r.id)).toEqual([
      'one-five',
      'twenty',
      'new',
    ]);
  });

  it('does not change the list it is given', () => {
    sortCommunityRecipes(list, 'newest');
    expect(list[0]?.id).toBe('one-five');
  });
});

describe('parsePublicationForm', () => {
  const fields = {
    alias: null,
    description: '',
    steps: '',
    mealTypes: [],
    declaredDiet: null,
    prepMinutes: '',
  } as const;

  it('turns empty texts and time into null', () => {
    expect(parsePublicationForm(fields)).toEqual({
      ok: true,
      alias: null,
      request: {
        description: null,
        steps: null,
        mealTypes: [],
        declaredDiet: null,
        prepMinutes: null,
      },
    });
  });

  it('trims the texts and the alias, and keeps the diet', () => {
    const parsed = parsePublicationForm({
      ...fields,
      alias: '  cocina_lenta ',
      description: '  Rápida y jugosa. ',
      steps: ' Batir los huevos.\nCuajar. ',
      declaredDiet: 'vegetarian',
      prepMinutes: ' 25 ',
    });
    expect(parsed).toEqual({
      ok: true,
      alias: 'cocina_lenta',
      request: {
        description: 'Rápida y jugosa.',
        steps: 'Batir los huevos.\nCuajar.',
        mealTypes: [],
        declaredDiet: 'vegetarian',
        prepMinutes: 25,
      },
    });
  });

  it('orders the meals as the day goes and drops repeats', () => {
    const parsed = parsePublicationForm({
      ...fields,
      mealTypes: ['dinner', 'breakfast', 'dinner'],
    });
    expect(parsed.ok && parsed.request.mealTypes).toEqual(['breakfast', 'dinner']);
  });

  it.each(['ab', 'a'.repeat(25), 'con espacio', 'mal@alias', ''])(
    'refuses the alias %j by its format',
    (alias) => {
      expect(parsePublicationForm({ ...fields, alias })).toEqual({
        ok: false,
        errors: { alias: 'alias_format' },
      });
    },
  );

  it('screens the alias and the texts', () => {
    expect(
      parsePublicationForm({
        ...fields,
        alias: 'nutricionista_ana',
        description: 'Escríbeme a ana@correo.es',
        steps: 'Mezclar. Llama al 600 123 456',
      }),
    ).toEqual({
      ok: false,
      errors: { alias: 'reserved', description: 'contact_details', steps: 'contact_details' },
    });
  });

  it.each(['0', '241', '12,5', 'veinte', '-3'])('refuses %j minutes', (prepMinutes) => {
    expect(parsePublicationForm({ ...fields, prepMinutes })).toEqual({
      ok: false,
      errors: { prepMinutes: 'prep_minutes' },
    });
  });

  it('accepts 1 and 240 minutes', () => {
    for (const [text, minutes] of [
      ['1', 1],
      ['240', 240],
    ] as const) {
      const parsed = parsePublicationForm({ ...fields, prepMinutes: text });
      expect(parsed.ok && parsed.request.prepMinutes).toBe(minutes);
    }
  });
});
