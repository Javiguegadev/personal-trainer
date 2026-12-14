/**
 * The strength references and cohorts of the mock backend (spec 024). The references are the real
 * ones of the mock catalog's lifts: `strength.json` holds the anchor curves and the derived lifts'
 * ratios, written by `pnpm --filter @pt/db strength:snapshot`, and each derived table is built here
 * with `derivedQuantiles`, as `import:strength` does. The cohorts stand in for the app's users, like
 * the dev seed's synthetic users (AC16): every lift with a reference has one, drawn from the
 * reference of 18–29, with the n below; a lift without a reference has none ("Aún no hay suficientes
 * datos", AC9).
 */
import {
  AgeBandSchema,
  QuantilesSchema,
  StrengthGroupSchema,
  type StrengthCohort,
  type StrengthGroup,
  type StrengthReference,
} from '@pt/contracts';
import { cohortPoints, derivedQuantiles, ratioAtPercentile, roundTo } from '@pt/core';
import { z } from 'zod';
import { MOCK_EXERCISES } from './exercises';
import data from './strength.json';

const DataSchema = z.object({
  anchors: z.array(
    z.object({
      key: z.string(),
      sex: StrengthGroupSchema,
      ageBand: AgeBandSchema,
      quantiles: QuantilesSchema,
      approximate: z.boolean(),
    }),
  ),
  derived: z.array(
    z.object({
      key: z.string(),
      anchorKey: z.string(),
      ratio: z.object({ female: z.number(), male: z.number() }),
    }),
  ),
});

const idOfKey = new Map(MOCK_EXERCISES.map((e) => [e.key, e.id]));

function buildReferences(): StrengthReference[] {
  const { anchors, derived } = DataSchema.parse(data);
  const rows: StrengthReference[] = [];
  for (const anchor of anchors) {
    const anchorId = idOfKey.get(anchor.key);
    if (!anchorId) continue;
    rows.push({
      exerciseId: anchorId,
      sex: anchor.sex,
      ageBand: anchor.ageBand,
      quantiles: anchor.quantiles,
      anchorExerciseId: null,
      ratio: null,
      approximate: anchor.approximate,
    });
    for (const lift of derived) {
      const id = idOfKey.get(lift.key);
      if (lift.anchorKey !== anchor.key || !id) continue;
      rows.push({
        exerciseId: id,
        sex: anchor.sex,
        ageBand: anchor.ageBand,
        quantiles: derivedQuantiles(anchor.quantiles, lift.ratio[anchor.sex]),
        anchorExerciseId: anchorId,
        ratio: lift.ratio[anchor.sex],
        approximate: true,
      });
    }
  }
  return rows;
}

/** Every reference row of the mock catalog's lifts. */
export const MOCK_STRENGTH_REFERENCES: readonly StrengthReference[] = buildReferences();

/** The app's users of each lift in the mock: "comparado … con 320 hombres de la app" (AC10). */
export const MOCK_COHORT_SIZES = {
  anchor: { male: 320, female: 180 },
  derived: { male: 140, female: 70 },
} as const satisfies Record<string, Record<StrengthGroup, number>>;

/** The references of a group for some lifts, as `listStrengthReferences` gives them. */
export function mockStrengthReferences(
  group: StrengthGroup,
  exerciseIds: readonly string[],
): StrengthReference[] {
  return MOCK_STRENGTH_REFERENCES.filter(
    (r) => r.sex === group && exerciseIds.includes(r.exerciseId),
  );
}

/** The cohorts of a group for some lifts: only lifts with a reference have one. */
export function mockStrengthCohorts(
  group: StrengthGroup,
  exerciseIds: readonly string[],
  computedAt: string,
): StrengthCohort[] {
  return mockStrengthReferences(group, exerciseIds)
    .filter((r) => r.ageBand === '18-29')
    .map((reference) => {
      const n = MOCK_COHORT_SIZES[reference.anchorExerciseId ? 'derived' : 'anchor'][group];
      const quantiles = Object.fromEntries(
        cohortPoints(n).map((p) => [
          String(p),
          roundTo(ratioAtPercentile(reference.quantiles, p), 2),
        ]),
      );
      return {
        exerciseId: reference.exerciseId,
        sex: group,
        n,
        quantiles,
        includesSynthetic: true,
        computedAt,
      };
    });
}
