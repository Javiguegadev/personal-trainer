import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CATALOG_COLUMNS, parseCatalog, parseCsv } from './parse';

const HEADER = CATALOG_COLUMNS.join(',');

describe('parseCsv', () => {
  it('reads quoted fields with commas, doubled quotes and CRLF lines', () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n1,2,3\n')).toEqual([
      ['a', 'b, c', 'd "e"'],
      ['1', '2', '3'],
    ]);
  });
});

describe('parseCatalog (spec 005 AC1)', () => {
  it('reads names, synonyms and servings in both languages', () => {
    const csv = `${HEADER}
d-huevo,ciqual-2025,22000,9,Huevo entero crudo,huevo | huevos,1 huevo mediano (55 g) | 1 huevo grande (65 g),"Egg, whole, raw",1 medium egg (55 g) | 1 large egg (65 g),,,,,`;
    expect(parseCatalog(csv)).toEqual({
      errors: [],
      entries: [
        {
          key: 'd-huevo',
          source: 'ciqual-2025',
          sourceId: '22000',
          popularity: 9,
          nameEs: 'Huevo entero crudo',
          nameEn: 'Egg, whole, raw',
          synonymsEs: ['huevo', 'huevos'],
          servings: [
            { labelEs: '1 huevo mediano', labelEn: '1 medium egg', grams: 55 },
            { labelEs: '1 huevo grande', labelEn: '1 large egg', grams: 65 },
          ],
          unit: 'g',
          density: null,
          dietOrigin: null,
          allergens: [],
          containsAlcohol: false,
        },
      ],
    });
  });

  it('reads a drink in ml with its density and servings in ml (spec 020 AC1)', () => {
    const csv = `${HEADER}
c-leche,ciqual-2025,19041,9,Leche semidesnatada,,1 vaso (250 ml) | 1 taza (200 ml),Semi-skimmed milk,1 glass (250 ml) | 1 cup (200 ml),ml,1.03,,,`;
    const [milk] = parseCatalog(csv).entries;
    expect(milk).toMatchObject({
      unit: 'ml',
      density: 1.03,
      servings: [
        { labelEs: '1 vaso', labelEn: '1 glass', grams: 250 },
        { labelEs: '1 taza', labelEn: '1 cup', grams: 200 },
      ],
    });
  });

  it('rejects a drink without a valid density and a serving in another unit (spec 020 AC1)', () => {
    const csv = `${HEADER}
e-a,ciqual-2025,1,5,A,,1 vaso (200 ml),A,1 glass (200 ml),ml,,,,
e-b,ciqual-2025,2,5,B,,1 vaso (200 ml),B,1 glass (200 ml),ml,2.5,,,
e-c,ciqual-2025,3,5,C,,1 vaso (200 g),C,1 glass (200 g),ml,1.04,,,
e-d,ciqual-2025,4,5,D,,1 vaso (200 ml),D,1 glass (200 ml),,,,,
e-e,ciqual-2025,5,5,E,,1 pieza (100 g),E,1 piece (100 g),g,1.01,,,
e-f,ciqual-2025,6,5,F,,,F,,l,,,,
e-g,ciqual-2025,7,5,G,,1 vaso (200 ml),G,1 glass (200 ml),ml,1.0345,,,`;
    const result = parseCatalog(csv);
    expect(result.entries).toEqual([]);
    expect(result.errors.map((e) => e.reason)).toEqual([
      'e-a: a food in ml needs a density between 0.5 and 2 g/ml',
      'e-b: a food in ml needs a density between 0.5 and 2 g/ml',
      'e-c: serving in g, but the food is in ml: "1 vaso (200 g)"',
      'e-d: serving in ml, but the food is in g: "1 vaso (200 ml)"',
      'e-e: only a food in ml has a density',
      'e-f: unit must be g or ml',
      'e-g: a food in ml needs a density between 0.5 and 2 g/ml',
    ]);
  });

  it('reads the curated origin and EU-14 allergens of a dish ingredient (spec 025 AC1)', () => {
    const csv = `${HEADER}
c-pan,ciqual-2025,1,5,Pan,,,Bread,,,,plant,gluten | sesame-seeds,
c-arroz,ciqual-2025,2,5,Arroz,,,Rice,,,,plant,,
c-x,ciqual-2025,3,5,X,,,X,,,,,milk,
c-y,ciqual-2025,4,5,Y,,,Y,,,,animal,,
c-z,ciqual-2025,5,5,Z,,,Z,,,,meat,kiwi,
c-w,ciqual-2025,6,5,W,,,W,,,,dairy_egg,milk | milk,`;
    const result = parseCatalog(csv);
    expect(result.entries.map((e) => [e.key, e.dietOrigin, e.allergens])).toEqual([
      ['c-pan', 'plant', ['en:gluten', 'en:sesame-seeds']],
      ['c-arroz', 'plant', []],
    ]);
    expect(result.errors.map((e) => e.reason)).toEqual([
      'c-x: allergens are listed only with a diet_origin',
      'c-y: diet_origin must be one of plant, dairy_egg, fish, meat',
      'c-z: unknown allergen "kiwi"',
      'c-w: repeated allergen "milk"',
    ]);
  });

  it('reports invalid rows and keeps the valid ones', () => {
    const csv = `${HEADER}
b-ok,ciqual-2025,1,5,Manzana,,1 pieza (150 g),Apple,1 piece (150 g),,,,,
B Bad,ciqual-2025,2,5,X,,,X,,,,,,
b-dup,ciqual-2025,1,5,Manzana 2,,,Apple 2,,,,,,
b-pop,ciqual-2025,3,12,X,,,X,,,,,,
b-grams,ciqual-2025,4,5,X,,1 vaso,X,1 glass,,,,,
b-mismatch,ciqual-2025,5,5,X,,1 vaso (200 g),X,1 glass (250 g),,,,,
b-ok,ciqual-2025,6,5,X,,,X,,,,,,`;
    const result = parseCatalog(csv);
    expect(result.entries.map((e) => e.key)).toEqual(['b-ok']);
    expect(result.errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(result.errors[1]!.reason).toContain('duplicate source record');
    expect(result.errors[5]!.reason).toContain('duplicate key');
  });

  it('reads the curated catalog without errors, its drinks in ml (spec 020 AC1)', () => {
    const csv = readFileSync(fileURLToPath(new URL('./foods.csv', import.meta.url)), 'utf8');
    const { entries, errors } = parseCatalog(csv);
    expect(errors).toEqual([]);
    const drinks = entries.filter((e) => e.unit === 'ml');
    expect(drinks.length).toBe(58);
    expect(drinks.every((e) => e.density !== null)).toBe(true);
    expect(drinks.map((e) => e.key)).toEqual(
      expect.arrayContaining([
        'c-leche-semidesnatada',
        'e-cerveza',
        'e-refresco-cola',
        'a-gazpacho',
      ]),
    );
    const powder = entries.find((e) => e.key === 'e-cacao-soluble');
    expect(powder?.unit).toBe('g');
  });

  it('marks the alcoholic drinks of the catalog, never an alcohol-free one (spec 023)', () => {
    const csv = readFileSync(fileURLToPath(new URL('./foods.csv', import.meta.url)), 'utf8');
    const alcoholic = parseCatalog(csv)
      .entries.filter((e) => e.containsAlcohol)
      .map((e) => e.key);
    expect(alcoholic).toEqual(
      expect.arrayContaining(['e-cerveza', 'e-vino-tinto', 'e-sangria', 'e-sidra', 'e-whisky']),
    );
    expect(alcoholic).toHaveLength(16);
    for (const key of ['e-cerveza-sin-alcohol', 'e-agua-mineral', 'e-mosto', 'c-leche-entera']) {
      expect(alcoholic).not.toContain(key);
    }
  });

  it('reads the alcohol cell: yes or empty, and only for a drink in ml (spec 023)', () => {
    const csv = `${HEADER}
e-vino,ciqual-2025,1,5,Vino,,1 copa (150 ml),Wine,1 glass (150 ml),ml,0.99,,,yes
e-agua,ciqual-2025,2,5,Agua,,1 vaso (250 ml),Water,1 glass (250 ml),ml,1,,,
e-x,ciqual-2025,3,5,X,,1 vaso (250 ml),X,1 glass (250 ml),ml,1,,,si
b-y,ciqual-2025,4,5,Y,,,Y,,,,,,yes`;
    const result = parseCatalog(csv);
    expect(result.entries.map((e) => [e.key, e.containsAlcohol])).toEqual([
      ['e-vino', true],
      ['e-agua', false],
    ]);
    expect(result.errors.map((e) => e.reason)).toEqual([
      'e-x: alcohol must be yes or empty',
      'b-y: only a drink in ml has alcohol',
    ]);
  });

  it('rejects a file with another header', () => {
    expect(parseCatalog('key,name\nx,y').errors[0]!.line).toBe(1);
  });
});
