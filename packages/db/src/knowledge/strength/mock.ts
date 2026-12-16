import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGE_BANDS, type AgeBand, type Quantiles, type StrengthGroup } from '@pt/contracts';
import { ANCHOR_KEYS, STRENGTH_GROUPS, anchorQuantiles, type DerivedRow } from './build';
import type { OplSummary } from './opl';

/**
 * The strength references for the mock backend of `@pt/api-client` (web mock build and E2E, spec
 * 024): the anchor curves per sex and age band, and the accepted derived lifts with their ratios. The
 * mock builds each derived lift's table with `derivedQuantiles`, as `import:strength` does, so both
 * give the same rows. Written by `strength:snapshot`; a test fails when it is out of date.
 */

const here = dirname(fileURLToPath(import.meta.url));
export const mockStrengthPath = resolve(here, '../../../../api-client/src/mock/strength.json');

/** The shape `@pt/api-client/mock` reads (`mock/strength.ts` checks it). */
export interface MockStrengthData {
  anchors: {
    key: string;
    sex: StrengthGroup;
    ageBand: AgeBand;
    quantiles: Quantiles;
    approximate: boolean;
  }[];
  derived: { key: string; anchorKey: string; ratio: Record<StrengthGroup, number> }[];
}

export function mockStrengthData(
  summary: Pick<OplSummary, 'quantiles' | 'medianToBench'>,
  derived: readonly DerivedRow[],
): MockStrengthData {
  const anchors: MockStrengthData['anchors'] = [];
  for (const sex of STRENGTH_GROUPS) {
    for (const ageBand of AGE_BANDS) {
      const curves = anchorQuantiles(summary, sex, ageBand);
      for (const key of ANCHOR_KEYS) {
        // As `buildStrengthReferences`: only the bench press is measured end to end.
        anchors.push({
          key,
          sex,
          ageBand,
          quantiles: curves[key],
          approximate: key !== 'press-banca',
        });
      }
    }
  }
  return {
    anchors,
    derived: derived
      .filter((row) => row.status === 'accepted')
      .map((row) => ({ key: row.key, anchorKey: row.anchor, ratio: row.ratio })),
  };
}

/** One anchor row or derived lift per line, so a diff shows what changed. */
export function formatMockStrengthData(data: MockStrengthData): string {
  const lines = (rows: readonly unknown[]) =>
    rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
  return `{\n  "anchors": [\n${lines(data.anchors)}\n  ],\n  "derived": [\n${lines(data.derived)}\n  ]\n}\n`;
}
