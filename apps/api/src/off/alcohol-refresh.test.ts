import { describe, expect, it } from 'vitest';
import { refreshOffAlcohol, type StoredDrinkProduct } from './alcohol-refresh';
import type { OffLookup } from './client';

const product = (barcode: string, containsAlcohol = false): StoredDrinkProduct => ({
  id: `id-${barcode}`,
  barcode,
  name: `Producto ${barcode}`,
  containsAlcohol,
});

const ANSWERS: Record<string, OffLookup> = {
  '11111111': {
    status: 'found',
    product: { categoriesTags: ['en:alcoholic-beverages', 'en:beers'], alcohol100g: 5 },
  },
  '22222222': { status: 'found', product: { categoriesTags: ['en:waters'] } },
  '33333333': { status: 'not_found' },
  '44444444': { status: 'unavailable' },
  '55555555': {
    status: 'found',
    product: { categoriesTags: ['en:alcoholic-beverages', 'en:alcohol-free-beers'] },
  },
};

async function run(products: StoredDrinkProduct[], dryRun = false) {
  const saved: [string, boolean][] = [];
  const looked: string[] = [];
  let waits = 0;
  const report = await refreshOffAlcohol({
    products,
    lookup: async (barcode) => {
      looked.push(barcode);
      return ANSWERS[barcode]!;
    },
    save: async (id, containsAlcohol) => {
      saved.push([id, containsAlcohol]);
    },
    wait: async () => {
      waits++;
    },
    dryRun,
  });
  return { report, saved, looked, waits };
}

describe('refreshOffAlcohol (spec 023 D4)', () => {
  it('marks a scanned beer, clears a wrong mark, and leaves the rest', async () => {
    const { report, saved, waits } = await run([
      product('11111111'),
      product('22222222'),
      product('33333333'),
      product('44444444'),
      product('55555555', true),
    ]);
    expect(saved).toEqual([
      ['id-11111111', true],
      ['id-55555555', false],
    ]);
    expect(report.checked).toBe(5);
    expect(report.marked.map((p) => p.barcode)).toEqual(['11111111']);
    expect(report.cleared.map((p) => p.barcode)).toEqual(['55555555']);
    expect(report.notFound.map((p) => p.barcode)).toEqual(['33333333']);
    expect(report.unavailable.map((p) => p.barcode)).toEqual(['44444444']);
    // One request at a time, with a pause between them.
    expect(waits).toBe(4);
  });

  it('writes nothing in a dry run, and reports the same', async () => {
    const { report, saved } = await run([product('11111111')], true);
    expect(saved).toEqual([]);
    expect(report.marked.map((p) => p.barcode)).toEqual(['11111111']);
  });

  it('does not write a product that is already right', async () => {
    const { saved } = await run([product('11111111', true), product('22222222')]);
    expect(saved).toEqual([]);
  });
});
