import { describe, expect, it } from 'vitest';
import { buildCatalogRows, formatReport } from './build';
import type { CatalogEntry } from './catalog/parse';

const entry = (key: string, sourceId: string, density: number | null = null): CatalogEntry => ({
  key,
  source: 'ciqual-2025',
  sourceId,
  popularity: 5,
  nameEs: key,
  nameEn: key,
  synonymsEs: [],
  servings: [],
  unit: density === null ? 'g' : 'ml',
  density,
  dietOrigin: null,
  allergens: [],
  containsAlcohol: false,
});

describe('buildCatalogRows for drinks in ml (spec 020 AC1, AC2)', () => {
  const milk = { kcal: 47.7, proteinG: 3.48, carbsG: 5, fatG: 1.56, fiberG: 0, alcoholG: null };
  const whisky = { kcal: 250, proteinG: 0, carbsG: 0, fatG: 0, fiberG: null, alcoholG: 35 };
  const report = buildCatalogRows(
    [entry('c-leche', '1', 1.03), entry('e-whisky', '2', 0.95), entry('e-agua', '3', 1)],
    (_source, id) =>
      id === '1'
        ? milk
        : id === '2'
          ? whisky
          : { ...milk, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );

  it('stores the values per 100 ml: per 100 g × density, to two decimals', () => {
    expect(report.rows[0]!.values).toEqual({
      kcal: 49.13,
      proteinG: 3.58,
      carbsG: 5.15,
      fatG: 1.61,
      fiberG: 0,
      alcoholG: null,
    });
    expect(report.rows[1]!.values.kcal).toBe(237.5);
    expect(report.rows[1]!.values.alcoholG).toBe(33.25);
  });

  it('runs the energy check on the source values per 100 g', () => {
    expect(report.energyChecks).toEqual([]);
  });

  it('lists every drink with its density for review, those at 1.00 apart', () => {
    expect(report.drinks).toEqual([
      { key: 'c-leche', density: 1.03 },
      { key: 'e-whisky', density: 0.95 },
      { key: 'e-agua', density: 1 },
    ]);
    const text = formatReport(report, []);
    expect(text).toContain('- Drinks in ml: 3 (density 1.00: 1)');
    expect(text).toContain('- c-leche: 1.030 g/ml');
    expect(text).toContain('- e-agua: 1.000 g/ml (check)');
  });
});

describe('buildCatalogRows (spec 005 AC1, AC2)', () => {
  const values = {
    ok: { kcal: 165, proteinG: 10, carbsG: 20, fatG: 5, fiberG: null, alcoholG: null },
    off: { kcal: 300, proteinG: 10, carbsG: 20, fatG: 5, fiberG: 1, alcoholG: null },
  };
  const report = buildCatalogRows(
    [entry('a-ok', '1'), entry('a-off', '2'), entry('a-unknown', '3'), entry('a-missing', '4')],
    (_source, id) =>
      id === '1' ? values.ok : id === '2' ? values.off : id === '4' ? { missing: 'fatG' } : null,
  );

  it('imports the entries with values and skips the others with a reason', () => {
    expect(report.rows.map((r) => r.entry.key)).toEqual(['a-ok', 'a-off']);
    expect(report.skipped).toEqual([
      { key: 'a-unknown', reason: 'unknown record ciqual-2025:3' },
      { key: 'a-missing', reason: 'missing fatG' },
    ]);
  });

  it('lists the foods whose kcal are far from their macros, and still imports them', () => {
    expect(report.energyChecks).toEqual([{ key: 'a-off', kcal: 300, computed: 167 }]);
  });

  it('formats a report with every section', () => {
    const text = formatReport(report, [{ line: 7, reason: 'x: duplicate key' }]);
    expect(text).toContain('- Imported: 2');
    expect(text).toContain('- line 7: x: duplicate key');
    expect(text).toContain('- a-unknown: unknown record ciqual-2025:3');
    expect(text).toContain('- a-off: 300 kcal, macros give 167 kcal');
  });
});
