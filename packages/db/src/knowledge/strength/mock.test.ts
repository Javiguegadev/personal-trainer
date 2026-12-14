import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { derivedQuantiles } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { buildStrengthReferences, parseDerived } from './build';
import { formatMockStrengthData, mockStrengthData, mockStrengthPath } from './mock';
import type { OplSummary } from './opl';

const here = dirname(fileURLToPath(import.meta.url));
const summary = JSON.parse(readFileSync(resolve(here, 'opl-summary.json'), 'utf8')) as OplSummary;
const derived = parseDerived(readFileSync(resolve(here, 'derived.csv'), 'utf8'));
const data = mockStrengthData(summary, derived);

describe('the mock backend strength references (spec 024)', () => {
  it('match the committed sources (run `pnpm --filter @pt/db strength:snapshot`)', () => {
    const expected = formatMockStrengthData(data);
    expect(readFileSync(mockStrengthPath, 'utf8').replace(/\r\n/g, '\n')).toBe(expected);
  });

  it('write one row per line, as valid JSON', () => {
    const text = formatMockStrengthData(data);
    expect(JSON.parse(text)).toEqual(data);
    expect(text.split('\n').length).toBe(data.anchors.length + data.derived.length + 7);
  });

  it('give the mock the same rows as import:strength', () => {
    const rebuilt = [
      ...data.anchors.map((a) => ({ ...a, anchorKey: null, ratio: null })),
      ...data.anchors.flatMap((anchor) =>
        data.derived
          .filter((d) => d.anchorKey === anchor.key)
          .map((d) => ({
            key: d.key,
            sex: anchor.sex,
            ageBand: anchor.ageBand,
            quantiles: derivedQuantiles(anchor.quantiles, d.ratio[anchor.sex]),
            approximate: true,
            anchorKey: d.anchorKey,
            ratio: d.ratio[anchor.sex],
          })),
      ),
    ];
    const key = (r: { key: string; sex: string; ageBand: string }) =>
      `${r.key}|${r.sex}|${r.ageBand}`;
    const imported = buildStrengthReferences(summary, derived).map(({ source: _, ...row }) => row);
    expect(rebuilt.sort((a, b) => key(a).localeCompare(key(b)))).toEqual(
      imported.sort((a, b) => key(a).localeCompare(key(b))),
    );
  });
});
