/**
 * Meal correction eval (spec 038 AC18), against the real model and the catalog of the dev database:
 *
 *   pnpm --filter @pt/api eval:meal-correction:check   # the cases against the catalog, free
 *   pnpm --filter @pt/api eval:meal-correction         # spends API money: ask before running it
 *
 * It runs the same code as the API (`createMealCorrector`). Run it before "Corregir" ships and on
 * every change of its prompt, the `search_foods` tool, the model or its effort, or the search.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AiUnavailableError, createMealCorrectionReader, createMessageFn } from '@pt/ai';
import {
  MEAL_DRAFT_LIMITS,
  MealCorrectionRequestSchema,
  type Food,
  type MealCorrectionResponse,
  type Portion,
} from '@pt/contracts';
import { portionPreview, type CorrectionRow } from '@pt/core';
import { createDb } from '@pt/db';
import { createCatalogCache, toFood } from '../src/services/foods';
import { createMealCorrector } from '../src/services/meal-draft';
import { createDrizzleStore } from '../src/store/drizzle-store';

const EVAL_USER = '00000000-0000-4000-8000-000000000000';
const CONCURRENCY = 8;
const GATE_EXACT = 0.9;
const GATE_UNNAMED = 0.02;

interface ExpectedChange {
  /** Accepted keys of a swap; absent when the food stays. */
  keys?: string[];
  grams: number;
}

interface Case {
  kind: string;
  /** `key:2` is two of the food's first serving; `key:150g` is a quantity. The key names the row. */
  rows: string[];
  text: string;
  change?: Record<string, ExpectedChange>;
  remove?: string[];
  /** `*word` accepts any key with that word; null grams accepts any quantity. */
  add?: { keys: string[]; grams: number | null }[];
  /** Share the grams may differ; 5 % by default. */
  tolerance?: number;
  /** A removal plus an addition may also come as one swap of the removed row. */
  orSwap?: boolean;
  /** The food is not in the catalog: only the rows of the draft are checked. */
  loose?: boolean;
}

function parseRow(row: string, byKey: ReadonlyMap<string, Food>): CorrectionRow {
  const [key = '', amount = ''] = row.split(':');
  const food = byKey.get(key);
  if (!food) throw new Error(`Unknown key ${key}`);
  const serving = food.servings[0];
  const portion: Portion = amount.endsWith('g')
    ? { kind: 'grams', grams: Number(amount.slice(0, -1)) }
    : { kind: 'serving', servingId: serving?.id ?? '', servings: Number(amount) };
  if (!portionPreview(food, portion)) throw new Error(`Bad portion ${row}`);
  return {
    key,
    food,
    portion,
    mention: food.name,
    quantityAssumed: false,
    confidence: 'high',
  };
}

const accepts = (keys: readonly string[], key: string) =>
  keys.some((k) => (k.startsWith('*') ? key.includes(k.slice(1)) : k === key));

function problemsOf(c: Case, byKey: ReadonlyMap<string, Food>): string[] {
  const problems: string[] = [];
  try {
    const rows = c.rows.map((row) => parseRow(row, byKey));
    const request = MealCorrectionRequestSchema.safeParse({
      text: c.text,
      locale: 'es',
      rows: rows.map((r) => ({
        key: r.key,
        foodId: r.food.id,
        portion: r.portion,
        mention: r.mention.slice(0, MEAL_DRAFT_LIMITS.mentionMax),
        quantityAssumed: r.quantityAssumed,
        confidence: r.confidence,
      })),
    });
    if (!request.success) problems.push('the request is not valid');
    const named = [...Object.keys(c.change ?? {}), ...(c.remove ?? [])];
    for (const key of named) if (!rows.some((r) => r.key === key)) problems.push(`no row ${key}`);
  } catch (error) {
    problems.push((error as Error).message);
  }
  const keys = [
    ...Object.values(c.change ?? {}).flatMap((e) => e.keys ?? []),
    ...(c.add ?? []).flatMap((a) => a.keys),
  ];
  for (const key of keys) {
    if (key.startsWith('*') ? ![...byKey.keys()].some((k) => accepts([key], k)) : !byKey.has(key))
      problems.push(`unknown key ${key}`);
  }
  return problems.map((p) => `"${c.text}": ${p}`);
}

interface Grade {
  /** What does not match the expected draft; empty when it is right. */
  wrong: string[];
  /** Rows the sentence does not name that changed. */
  unnamed: string[];
}

function grade(c: Case, rows: CorrectionRow[], result: MealCorrectionResponse): Grade {
  const changes = result.status === 'ok' ? result.changes : [];
  const wrong: string[] = [];
  const unnamed: string[] = [];
  const close = (food: Food, portion: Portion, grams: number) => {
    const got = portionPreview(food, portion)?.grams ?? 0;
    return Math.abs(got - grams) / grams <= (c.tolerance ?? 0.05) + 1e-9;
  };
  const free = changes.flatMap((change) => (change.kind === 'add' ? [change.item] : []));
  const missing = [...(c.add ?? [])];
  const take = (item: { food: Food; portion: Portion }) => {
    const i = missing.findIndex(
      (a) =>
        accepts(a.keys, item.food.key) &&
        (a.grams === null || close(item.food, item.portion, a.grams)),
    );
    if (i === -1) return false;
    missing.splice(i, 1);
    return true;
  };

  for (const row of rows) {
    const change = changes.find((x) => x.kind !== 'add' && x.key === row.key);
    const expected = c.change?.[row.key];
    if (c.remove?.includes(row.key)) {
      if (change?.kind === 'remove') continue;
      if (c.orSwap && change?.kind === 'update' && take(change.item)) continue;
      wrong.push(`${row.key} stays`);
    } else if (expected) {
      const item = change?.kind === 'update' ? change.item : row;
      const right =
        change?.kind !== 'remove' &&
        accepts(expected.keys ?? [row.food.key], item.food.key) &&
        close(item.food, item.portion, expected.grams);
      if (!right) {
        const grams = portionPreview(item.food, item.portion)?.grams;
        wrong.push(
          change?.kind === 'remove' ? `${row.key} removed` : `${item.food.key} ${grams} g`,
        );
      }
    } else if (change) {
      unnamed.push(row.key);
      wrong.push(`${row.key} changed`);
    }
  }
  if (!c.loose) {
    for (const item of free) if (!take(item)) wrong.push(`extra ${item.food.key}`);
    for (const a of missing) wrong.push(`missing ${a.keys[0]}`);
    if (result.status === 'ok' && result.unresolved.length > 0) {
      wrong.push(`not found: ${result.unresolved.map((u) => u.mention).join(', ')}`);
    }
  }
  return { wrong, unnamed };
}

async function mapPool<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let i = next++; i < items.length; i = next++) results[i] = await work(items[i] as T);
    }),
  );
  return results;
}

const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
};

async function main() {
  const checkOnly = process.argv.includes('--check');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see .env.example)');
  const here = dirname(fileURLToPath(import.meta.url));
  const cases = readFileSync(resolve(here, 'meal-correction/cases.jsonl'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as Case);

  const db = createDb(databaseUrl);
  try {
    const store = createDrizzleStore(db);
    const byKey = new Map((await store.listCatalog()).map((f) => [f.key, toFood(f, 'es')]));
    const problems = cases.flatMap((c) => problemsOf(c, byKey));
    if (cases.length < 60) problems.push(`only ${cases.length} cases (AC18 asks for 60)`);
    for (const problem of problems) console.log(`  ✗ ${problem}`);
    console.log(`${cases.length} cases, ${problems.length} problems`);
    if (problems.length > 0) {
      process.exitCode = 1;
      return;
    }
    if (checkOnly) return;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
    const now = () => new Date();
    const correct = createMealCorrector(
      { store, readMealCorrection: createMealCorrectionReader(createMessageFn(apiKey)), now },
      createCatalogCache(store, now),
    );
    const costs: number[] = [];
    const latencies: number[] = [];
    const grades = await mapPool(cases, async (c): Promise<Grade> => {
      const rows = c.rows.map((row) => parseRow(row, byKey));
      try {
        const request = { text: c.text, locale: 'es' as const, rows: [] };
        const { correction, usage } = await correct(EVAL_USER, request, rows);
        costs.push(usage.costUsd);
        latencies.push(usage.latencyMs);
        return grade(c, rows, correction);
      } catch (error) {
        if (!(error instanceof AiUnavailableError)) throw error;
        costs.push(error.usage.costUsd);
        latencies.push(error.usage.latencyMs);
        return { wrong: [`failed (${error.status})`], unnamed: [] };
      }
    });

    const right = grades.filter((g) => g.wrong.length === 0).length;
    const unnamed = grades.filter((g) => g.unnamed.length > 0).length;
    for (const kind of new Set(cases.map((c) => c.kind))) {
      const of = grades.filter((_, i) => cases[i]?.kind === kind);
      console.log(`${kind}: ${of.filter((g) => g.wrong.length === 0).length} / ${of.length}`);
    }
    for (const [i, g] of grades.entries()) {
      if (g.wrong.length > 0) console.log(`  ✗ "${cases[i]?.text}": ${g.wrong.join('; ')}`);
    }
    const share = (n: number) => `${((100 * n) / cases.length).toFixed(1)} %`;
    console.log(`Expected draft: ${right} / ${cases.length} (${share(right)}; gate 90 %)`);
    console.log(`Changed a row not named: ${unnamed} (${share(unnamed)}; gate ≤ 2 %)`);
    const cost = costs.reduce((a, b) => a + b, 0);
    console.log(`Cost: ${cost.toFixed(4)} USD (${(cost / cases.length).toFixed(5)} each)`);
    console.log(
      `Latency: median ${quantile(latencies, 0.5)} ms, p90 ${quantile(latencies, 0.9)} ms`,
    );
    const passed = right / cases.length >= GATE_EXACT && unnamed / cases.length <= GATE_UNNAMED;
    console.log(passed ? 'PASS' : 'FAIL');
    if (!passed) process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
