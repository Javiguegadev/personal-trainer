import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGE_BANDS, QuantilesSchema, STRENGTH_LIMITS } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { parseExerciseCatalog } from '../exercises/build';
import {
  ANCHOR_KEYS,
  STRENGTH_GROUPS,
  anchorQuantiles,
  buildStrengthReferences,
  parseDerived,
} from './build';
import type { OplSummary } from './opl';

const here = dirname(fileURLToPath(import.meta.url));
const summary = JSON.parse(readFileSync(resolve(here, 'opl-summary.json'), 'utf8')) as OplSummary;
const derived = parseDerived(readFileSync(resolve(here, 'derived.csv'), 'utf8'));
const rows = buildStrengthReferences(summary, derived);
const catalog = parseExerciseCatalog(
  readFileSync(resolve(here, '../catalog/exercises.csv'), 'utf8'),
).entries;
const weightKeys = catalog.filter((e) => e.tracking === 'weight_reps').map((e) => e.key);

/**
 * The catalog's weight exercises left without a reference (AC7b): machine, cable and loaded-bodyweight
 * lifts wait for the professional (`pending` in derived.csv); the rest are isolation, core or power
 * moves a 1RM does not describe well. They get a percentile from the app's users alone (AC9).
 */
const GAPS = [
  'cruces-polea',
  'cruces-polea-baja',
  'contractor-pecho',
  'press-pecho-maquina',
  'press-pecho-hammer',
  'press-inclinado-hammer',
  'press-banca-multipower',
  'press-inclinado-multipower',
  'dominadas-lastradas',
  'jalon-pecho',
  'jalon-agarre-cerrado',
  'jalon-triangulo',
  'jalon-supino',
  'jalon-unilateral',
  'remo-polea-baja',
  'remo-polea-unilateral',
  'remo-t',
  'remo-maquina',
  'remo-alto-maquina',
  'pullover-polea',
  'face-pull',
  'press-hombros-maquina',
  'press-hombros-multipower',
  'elevaciones-laterales-polea',
  'contractor-inverso',
  'cruces-posteriores-polea',
  'rotacion-externa-polea',
  'curl-martillo-cuerda',
  'curl-predicador-maquina',
  'curl-polea',
  'curl-polea-alta',
  'curl-biceps-maquina',
  'curl-muneca',
  'extension-muneca',
  'rodillo-muneca',
  'triceps-polea',
  'triceps-cuerda',
  'triceps-barra-v',
  'triceps-polea-supino',
  'triceps-polea-unilateral',
  'triceps-tras-nuca-cuerda',
  'fondos-maquina',
  'triceps-maquina',
  'sentadilla-hack',
  'sentadilla-multipower',
  'extension-cuadriceps',
  'curl-femoral-tumbado',
  'curl-femoral-sentado',
  'curl-femoral-pie',
  'patada-gluteo-polea',
  'abductores-maquina',
  'aductores-maquina',
  'pull-through',
  'gemelos-pie',
  'gemelos-sentado',
  'gemelos-prensa',
  'gemelos-mancuerna',
  'gemelos-multipower',
  'crunch-polea',
  'crunch-maquina',
  'press-pallof',
  'lenador-polea',
  'crunch-con-peso',
  'flexion-lateral-mancuerna',
  'swing-kettlebell',
  'thruster-kettlebell',
];

describe('strength references (spec 024 AC7b)', () => {
  const accepted = derived.filter((d) => d.status === 'accepted');
  const keys = [...ANCHOR_KEYS, ...accepted.map((d) => d.key)];

  it('has a row per sex and age band for every anchor and accepted derived lift', () => {
    expect(accepted.length).toBeGreaterThanOrEqual(40);
    for (const key of keys) {
      for (const sex of STRENGTH_GROUPS) {
        for (const band of AGE_BANDS) {
          const matches = rows.filter((r) => r.key === key && r.sex === sex && r.ageBand === band);
          expect(matches, `${key} ${sex} ${band}`).toHaveLength(1);
        }
      }
    }
    expect(rows).toHaveLength(keys.length * STRENGTH_GROUPS.length * AGE_BANDS.length);
  });

  it('points every derived lift to an existing anchor with a ratio of 0.05–2.5', () => {
    for (const row of derived) {
      expect(ANCHOR_KEYS as readonly string[], row.key).toContain(row.anchor);
      for (const ratio of [row.ratio.male, row.ratio.female]) {
        expect(ratio, row.key).toBeGreaterThanOrEqual(STRENGTH_LIMITS.derivedRatioMin);
        expect(ratio, row.key).toBeLessThanOrEqual(STRENGTH_LIMITS.derivedRatioMax);
      }
    }
  });

  it('only names weight exercises of the catalog, each once', () => {
    for (const key of [...keys, ...derived.map((d) => d.key)]) {
      expect(weightKeys, key).toContain(key);
    }
    expect(new Set(derived.map((d) => d.key)).size).toBe(derived.length);
  });

  it('keeps every table valid: at least two points, the ratio never falling', () => {
    for (const row of rows) {
      expect(QuantilesSchema.safeParse(row.quantiles).success, `${row.key} ${row.sex}`).toBe(true);
      const ratios = Object.entries(row.quantiles)
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, ratio]) => ratio);
      for (let i = 1; i < ratios.length; i++) {
        expect(ratios[i]!, `${row.key} ${row.sex} ${row.ageBand}`).toBeGreaterThan(ratios[i - 1]!);
      }
    }
  });

  it('marks every lift approximate except the bench press, and derived rows with their anchor', () => {
    for (const row of rows) {
      expect(row.approximate).toBe(row.key !== 'press-banca');
      expect(row.anchorKey === null).toBe((ANCHOR_KEYS as readonly string[]).includes(row.key));
    }
  });

  it('lists the catalog weight exercises left without a reference', () => {
    expect(weightKeys.filter((key) => !keys.includes(key))).toEqual(GAPS);
  });
});

describe('anchorQuantiles (D2, D6, D7)', () => {
  const men = anchorQuantiles(summary, 'male', '18-29');

  it('keeps the bench press norms from the 10th to the 90th percentile', () => {
    expect(men['press-banca']).toMatchObject({ '10': 0.8, '50': 1.06, '90': 1.48 });
  });

  it('joins the powerlifters tail at the 90th (D7)', () => {
    const opl = summary.quantiles.male['18-29'].bench;
    const k = 1.48 / opl['50']!;
    expect(men['press-banca']['95']).toBeCloseTo(k * opl['75']!, 3);
    expect(men['press-banca']['99']).toBeCloseTo(k * opl['95']!, 3);
  });

  it('draws the squat and the deadlift from the bench press and the powerlifters ratios (D2)', () => {
    const toBench = summary.medianToBench.male;
    expect(men.sentadilla['50']).toBeCloseTo(1.06 * toBench.squat, 3);
    expect(men['peso-muerto']['50']).toBeCloseTo(1.06 * toBench.deadlift, 3);
  });

  it('multiplies the seated leg press norm by the sled factor (D6)', () => {
    expect(men.prensa['50']).toBeCloseTo(1.91 * 1.5, 3);
  });
});
