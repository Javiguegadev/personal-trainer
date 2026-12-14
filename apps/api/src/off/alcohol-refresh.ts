import { offContainsAlcohol } from '@pt/core';
import type { LookupProduct } from './client';

/** A scanned product in ml as stored, before spec 023 read its alcohol. */
export interface StoredDrinkProduct {
  id: string;
  barcode: string;
  name: string;
  containsAlcohol: boolean;
}

export interface AlcoholRefreshReport {
  checked: number;
  /** Products now marked alcoholic: they stop counting as water. */
  marked: StoredDrinkProduct[];
  /** Products no longer marked. */
  cleared: StoredDrinkProduct[];
  /** Products Open Food Facts no longer has: left as they are. */
  notFound: StoredDrinkProduct[];
  /** Products Open Food Facts did not answer for: run the script again later. */
  unavailable: StoredDrinkProduct[];
}

/**
 * Reads again in Open Food Facts every scanned product in ml and stores whether it is alcoholic
 * (spec 023 D4): products scanned before migration 0023 have `contains_alcohol = false`, so a beer
 * scanned then would count as water, also when logged again from "Recientes". One request at a time,
 * with `wait` between them, as Open Food Facts asks. With `dryRun` nothing is written.
 */
export async function refreshOffAlcohol(deps: {
  products: readonly StoredDrinkProduct[];
  lookup: LookupProduct;
  save: (id: string, containsAlcohol: boolean) => Promise<void>;
  wait: () => Promise<void>;
  dryRun: boolean;
}): Promise<AlcoholRefreshReport> {
  const report: AlcoholRefreshReport = {
    checked: 0,
    marked: [],
    cleared: [],
    notFound: [],
    unavailable: [],
  };
  for (const [index, product] of deps.products.entries()) {
    if (index > 0) await deps.wait();
    const answer = await deps.lookup(product.barcode);
    report.checked++;
    if (answer.status === 'not_found') {
      report.notFound.push(product);
      continue;
    }
    if (answer.status === 'unavailable') {
      report.unavailable.push(product);
      continue;
    }
    const alcoholic = offContainsAlcohol(answer.product);
    if (alcoholic === product.containsAlcohol) continue;
    if (!deps.dryRun) await deps.save(product.id, alcoholic);
    (alcoholic ? report.marked : report.cleared).push(product);
  }
  return report;
}
