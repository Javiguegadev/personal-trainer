import { describe, expect, it } from 'vitest';
import {
  allergyTags,
  allergyGroups,
  dislikedGroup,
  euAllergensOf,
  mentionsAllergy,
  mentionsDislike,
  nameAllergens,
  nameDietOrigins,
  namesFitDiet,
} from './allergens';

describe('nameAllergens (spec 025 AC1)', () => {
  it.each([
    ['Queso fresco de Burgos', ['en:milk']],
    ['Pan integral de trigo', ['en:gluten']],
    ['Huevos de gallina', ['en:eggs']],
    ['Atún en conserva al natural', ['en:fish']],
    ['Langostinos cocidos', ['en:crustaceans']],
    ['Mejillones al vapor', ['en:molluscs']],
    ['Nueces', ['en:nuts']],
    ['Crema de cacahuete', ['en:peanuts']],
    ['Tofu firme', ['en:soybeans']],
    ['Tahini', ['en:sesame-seeds']],
    ['Mostaza de Dijon', ['en:mustard']],
    ['Vinagre de Jerez', ['en:sulphur-dioxide-and-sulphites']],
    ['Apio', ['en:celery']],
    ['Greek yogurt', ['en:milk']],
    ['Wholemeal bread', ['en:gluten']],
  ])('finds the allergen of «%s»', (name, expected) => {
    expect(nameAllergens(name)).toEqual(expected);
  });

  it('finds more than one, in the order of the EU list', () => {
    expect(nameAllergens('Pasta con salsa de queso y nueces')).toEqual([
      'en:gluten',
      'en:milk',
      'en:nuts',
    ]);
    expect(nameAllergens('marisco')).toEqual(['en:crustaceans', 'en:molluscs']);
    expect(nameAllergens('frutos secos')).toEqual(['en:peanuts', 'en:nuts']);
  });

  it('does not take a plant drink, nutmeg or a peanut butter for milk or nuts', () => {
    expect(nameAllergens('Leche de coco')).toEqual([]);
    expect(nameAllergens('Bebida de avena')).toEqual(['en:gluten']);
    expect(nameAllergens('Leche de soja')).toEqual(['en:soybeans']);
    expect(nameAllergens('Mantequilla de cacahuete')).toEqual(['en:peanuts']);
    expect(nameAllergens('Nuez moscada')).toEqual([]);
    expect(nameAllergens('Peanut butter')).toEqual(['en:peanuts']);
  });

  it('keeps milk in a lactose-free milk, and drops gluten with a gluten-free claim', () => {
    expect(nameAllergens('Leche sin lactosa')).toEqual(['en:milk']);
    expect(nameAllergens('Pan sin gluten')).toEqual([]);
    expect(nameAllergens('Gluten free pasta')).toEqual([]);
  });

  it('matches whole words only', () => {
    expect(nameAllergens('Panceta')).toEqual([]);
    expect(nameAllergens('Pimiento rojo')).toEqual([]);
    expect(nameAllergens('Coconut')).toEqual([]);
  });
});

describe('allergyTags (spec 025 Assumptions, AC9)', () => {
  it('maps the allergies the dictionary knows and keeps the rest for a name check', () => {
    expect(allergyTags(['Intolerancia a la lactosa', 'celiaquía', 'kiwi'])).toEqual({
      tags: ['en:gluten', 'en:milk'],
      byName: ['kiwi'],
    });
  });

  it('reads «sin gluten» or «no lactosa» typed as an allergy as gluten and milk', () => {
    expect(allergyTags(['sin gluten', 'no lactosa', 'lactose free'])).toEqual({
      tags: ['en:gluten', 'en:milk'],
      byName: [],
    });
  });

  it('ignores an allergy with no word to check', () => {
    expect(allergyTags(['alergia', 'y'])).toEqual({ tags: [], byName: [] });
  });
});

describe('allergyGroups (spec 033 review)', () => {
  it('reads a group anywhere in an allergy, and pork as all meat', () => {
    expect(allergyGroups('alergia a las legumbres y al kiwi')[0]?.tags).toContain('en:soybeans');
    expect(allergyGroups('carne')[0]?.diet).toBe('pescatarian');
    expect(allergyGroups('cerdo')[0]?.diet).toBe('pescatarian');
    expect(allergyGroups('kiwi')).toEqual([]);
  });
});

describe('dislikedGroup (spec 025 D50)', () => {
  it('reads a dislike that names a whole group as that group', () => {
    expect(dislikedGroup('pescado')).toEqual({ tags: ['en:fish'], diet: null, names: [] });
    expect(dislikedGroup('El pescado')?.tags).toEqual(['en:fish']);
    expect(dislikedGroup('Fish')?.tags).toEqual(['en:fish']);
    expect(dislikedGroup('mariscos')?.tags).toEqual(['en:crustaceans', 'en:molluscs']);
    expect(dislikedGroup('seafood')?.tags).toEqual(['en:crustaceans', 'en:molluscs']);
    expect(dislikedGroup('frutos secos')?.tags).toContain('en:nuts');
    expect(dislikedGroup('lácteos')?.tags).toEqual(['en:milk']);
    expect(dislikedGroup('dairy')?.tags).toEqual(['en:milk']);
    expect(dislikedGroup('la carne')).toEqual({ tags: [], diet: 'pescatarian', names: [] });
    expect(dislikedGroup('meat')?.diet).toBe('pescatarian');
    expect(dislikedGroup('legumbres')?.names).toEqual(
      expect.arrayContaining(['lentejas', 'garbanzos', 'alubias', 'lentils', 'chickpeas']),
    );
    expect(dislikedGroup('pulses')?.names).toContain('lentejas');
  });

  it('keeps a single food or a part of a group as a dislike by name', () => {
    for (const dislike of ['merluza', 'leche', 'huevo', 'pescado azul', 'carne picada', 'gambas']) {
      expect(dislikedGroup(dislike)).toBeNull();
    }
  });
});

describe('name checks (AC6, AC9)', () => {
  it('excludes a name with any word of an unknown allergy', () => {
    expect(mentionsAllergy('Macedonia de kiwis y naranja', 'kiwi')).toBe(true);
    expect(mentionsAllergy('Piña natural', 'kiwi y piña')).toBe(true);
    expect(mentionsAllergy('Ensalada de naranja', 'alergia al kiwi')).toBe(false);
  });

  it('excludes a name with every word of a dislike', () => {
    expect(mentionsDislike('Pimientos rojos asados', 'pimiento rojo')).toBe(true);
    expect(mentionsDislike('Lentejas rojas', 'pimiento rojo')).toBe(false);
    expect(mentionsDislike('Brócoli al vapor', 'brocoli')).toBe(true);
  });

  it('keeps the EU 14 of a food’s tags', () => {
    expect(euAllergensOf(['en:milk', 'en:kiwi', 'en:gluten'])).toEqual(['en:gluten', 'en:milk']);
  });
});

describe('the dictionary after the domain review', () => {
  it.each([
    ['Tortilla de patatas', ['en:eggs']],
    ['Spanish potato omelette', ['en:eggs']],
    ['Hummus', ['en:sesame-seeds']],
    ['Salsa de soja', ['en:gluten', 'en:soybeans']],
    ['Magdalena', ['en:gluten', 'en:eggs']],
    ['Natillas', ['en:eggs', 'en:milk']],
    ['Caracoles', ['en:molluscs']],
    ['Bebida láctea', ['en:milk']],
    ['Fideos', ['en:gluten']],
    ['Fideos de arroz', []],
    ['Butter beans', []],
    ['Chocolate negro sin leche', ['en:milk']],
  ])('reads «%s»', (name, expected) => {
    expect(nameAllergens(name)).toEqual(expected);
  });

  it('maps the legal wording, the singular and common Spanish terms', () => {
    expect(allergyTags(['frutos de cáscara']).tags).toEqual(['en:nuts']);
    expect(allergyTags(['fruto seco']).tags).toEqual(['en:peanuts', 'en:nuts']);
    expect(allergyTags(['APLV']).tags).toEqual(['en:milk']);
    expect(allergyTags(['anisakis']).tags).toEqual(['en:fish']);
  });

  it('checks by name the words of an allergy the dictionary did not read', () => {
    expect(allergyTags(['huevo y kiwi'])).toEqual({ tags: ['en:eggs'], byName: ['huevo y kiwi'] });
    expect(mentionsAllergy('Kiwi en rodajas', 'huevo y kiwi')).toBe(true);
    expect(mentionsAllergy('Huevo duro', 'huevo y kiwi')).toBe(false);
    expect(allergyTags(['alergia al huevo']).byName).toEqual([]);
  });
});

describe('diets by name (D4)', () => {
  it('reads the animal origins a name says', () => {
    expect(nameDietOrigins('Pollo al horno')).toEqual(['meat']);
    expect(nameDietOrigins('Salmón con eneldo')).toEqual(['fish']);
    expect(nameDietOrigins('Tortilla de patatas')).toEqual(['dairy_egg']);
    expect(nameDietOrigins('Tostada con miel')).toEqual(['dairy_egg']);
    expect(nameDietOrigins('Hamburguesa vegetal')).toEqual([]);
    expect(nameDietOrigins('Lentejas con verduras')).toEqual([]);
  });

  it('fits a diet only without what it rules out', () => {
    expect(namesFitDiet(['Pollo al horno'], 'vegan')).toBe(false);
    expect(namesFitDiet(['Pollo al horno'], 'omnivore')).toBe(true);
    expect(namesFitDiet(['Salmón con eneldo'], 'pescatarian')).toBe(true);
    expect(namesFitDiet(['Salmón con eneldo'], 'vegetarian')).toBe(false);
    expect(namesFitDiet(['Tortilla', 'Huevo', 'Patata'], 'vegetarian')).toBe(true);
    expect(namesFitDiet(['Tortilla', 'Huevo', 'Patata'], 'vegan')).toBe(false);
    expect(namesFitDiet(['Hamburguesa vegetal', 'Pan'], 'vegan')).toBe(true);
  });
});
