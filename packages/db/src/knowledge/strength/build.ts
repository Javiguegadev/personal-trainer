/**
 * The strength references of spec 024 (AC7, AC7b), built from three inputs:
 * - the Cooper Institute norms (`norms.ts`): bench press and leg press, the 10th to the 90th percentile;
 * - OpenPowerlifting's summary (`opl-summary.json`): the upper tail, and the squat/bench and
 *   deadlift/bench ratios (D2);
 * - the ratio table of the derived lifts (`derived.csv`): only the `accepted` rows are imported;
 *   machine, cable and loaded-bodyweight rows wait for the professional (`pending`).
 *
 * D7, the join: above the norms' 90th percentile the reference takes the shape of the upper half of
 * raw powerlifters of the same sex and age band, scaled to meet the norm there: with
 * `k = norm P90 / OPL P50`, the reference's 95th is `k × OPL P75` and its 99th `k × OPL P95`.
 */
import { AGE_BANDS, type AgeBand, type Quantiles, type StrengthGroup } from '@pt/contracts';
import { derivedQuantiles } from '@pt/core';
import { COOPER_BENCH, COOPER_LEG_PRESS, NORM_POINTS, SLED_FACTOR } from './norms';
import type { OplLift, OplSummary } from './opl';

export const STRENGTH_REFERENCE_VERSION = 'strength-v1';

export const STRENGTH_GROUPS: readonly StrengthGroup[] = ['female', 'male'];

/** The anchor lifts (catalog keys) and how each curve is drawn. */
export const ANCHOR_KEYS = ['press-banca', 'sentadilla', 'peso-muerto', 'prensa'] as const;
export type AnchorKey = (typeof ANCHOR_KEYS)[number];

/** Knowledge sources of the references (`sources.ts`). */
export const STRENGTH_SOURCE_IDS = {
  norms: 'acsm-cooper-norms',
  opl: 'openpowerlifting',
  ratios: 'strength-ratios-v1',
} as const;

export type DerivedLoad =
  'bar' | 'per_dumbbell' | 'one_weight' | 'sled' | 'machine' | 'cable' | 'bodyweight_plus';

export interface DerivedRow {
  key: string;
  anchor: string;
  ratio: { male: number; female: number };
  load: DerivedLoad;
  status: 'accepted' | 'pending';
  confidence: 'medium' | 'low';
  note: string;
}

export interface ReferenceRow {
  /** Catalog key of the exercise. */
  key: string;
  sex: StrengthGroup;
  ageBand: AgeBand;
  quantiles: Quantiles;
  anchorKey: string | null;
  ratio: number | null;
  approximate: boolean;
  source: string;
}

/** Parses `derived.csv` (no quoted fields). */
export function parseDerived(csv: string): DerivedRow[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const columns = header!.split(',');
  const at = (fields: string[], name: string) => fields[columns.indexOf(name)] ?? '';
  return lines.map((line) => {
    const fields = line.split(',');
    const male = Number(at(fields, 'ratio'));
    const female = at(fields, 'ratio_female') === '' ? male : Number(at(fields, 'ratio_female'));
    return {
      key: at(fields, 'key'),
      anchor: at(fields, 'anchor'),
      ratio: { male, female },
      load: at(fields, 'load') as DerivedLoad,
      status: at(fields, 'status') as DerivedRow['status'],
      confidence: at(fields, 'confidence') as DerivedRow['confidence'],
      note: at(fields, 'note'),
    };
  });
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/** The norms' 10th–90th percentiles as quantiles, times a factor. */
function normQuantiles(values: readonly number[], factor = 1): Quantiles {
  return Object.fromEntries(NORM_POINTS.map((p, i) => [String(p), round3(values[i]! * factor)]));
}

/** D7: the 95th and the 99th from the powerlifters' upper half, scaled to meet the curve at the 90th. */
function withTail(lower: Quantiles, opl: Record<string, number>): Quantiles {
  const k = lower['90']! / opl['50']!;
  return { ...lower, '95': round3(k * opl['75']!), '99': round3(k * opl['95']!) };
}

/** The anchor curves of one sex and age band. */
export function anchorQuantiles(
  summary: Pick<OplSummary, 'quantiles' | 'medianToBench'>,
  sex: StrengthGroup,
  band: AgeBand,
): Record<AnchorKey, Quantiles> {
  const opl = (lift: OplLift) => summary.quantiles[sex][band][lift];
  const bench = withTail(normQuantiles(COOPER_BENCH[sex][band]), opl('bench'));
  // D2: no general-population norm for the squat and the deadlift: the bench press norm times the
  // powerlifters' median squat/bench (deadlift/bench) ratio.
  const toBench = summary.medianToBench[sex];
  const squat = withTail(normQuantiles(COOPER_BENCH[sex][band], toBench.squat), opl('squat'));
  const deadlift = withTail(
    normQuantiles(COOPER_BENCH[sex][band], toBench.deadlift),
    opl('deadlift'),
  );
  // D6: the seated-machine norm times the sled factor; the tail with the bench press's shape.
  const legPress = normQuantiles(COOPER_LEG_PRESS[sex][band], SLED_FACTOR);
  legPress['95'] = round3(legPress['90']! * (bench['95']! / bench['90']!));
  legPress['99'] = round3(legPress['90']! * (bench['99']! / bench['90']!));
  return { 'press-banca': bench, sentadilla: squat, 'peso-muerto': deadlift, prensa: legPress };
}

/** Every reference row: the anchors and the accepted derived lifts, per sex and age band. */
export function buildStrengthReferences(
  summary: Pick<OplSummary, 'quantiles' | 'medianToBench'>,
  derived: readonly DerivedRow[],
): ReferenceRow[] {
  const rows: ReferenceRow[] = [];
  for (const sex of STRENGTH_GROUPS) {
    for (const band of AGE_BANDS) {
      const anchors = anchorQuantiles(summary, sex, band);
      for (const key of ANCHOR_KEYS) {
        rows.push({
          key,
          sex,
          ageBand: band,
          quantiles: anchors[key],
          anchorKey: null,
          ratio: null,
          // Only the bench press is measured end to end; D2 and D6 model the others.
          approximate: key !== 'press-banca',
          source:
            key === 'sentadilla' || key === 'peso-muerto'
              ? STRENGTH_SOURCE_IDS.opl
              : STRENGTH_SOURCE_IDS.norms,
        });
      }
      for (const row of derived) {
        if (row.status !== 'accepted') continue;
        const anchor = anchors[row.anchor as AnchorKey];
        if (!anchor) throw new Error(`${row.key}: unknown anchor ${row.anchor}`);
        rows.push({
          key: row.key,
          sex,
          ageBand: band,
          quantiles: derivedQuantiles(anchor, row.ratio[sex]),
          anchorKey: row.anchor,
          ratio: row.ratio[sex],
          approximate: true,
          source: STRENGTH_SOURCE_IDS.ratios,
        });
      }
    }
  }
  return rows;
}
