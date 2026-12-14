import { STRENGTH_LIMITS, type StrengthCohort, type StrengthReference } from '@pt/contracts';
import { addDays, type RatioSession } from '@pt/core';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  schema,
  type Db,
  type SQL,
} from '@pt/db';
import type { CohortUserRecord, StoredStrengthLift, Store } from '../deps';

const {
  bodyMeasurements,
  consents,
  exercises,
  profiles,
  strengthCohorts,
  strengthReferences,
  workouts,
  workoutSets,
} = schema;

type Reader = Pick<Db, 'select'>;

/** One `weight_reps` set with its workout, as the ranking reads it. */
interface SetLine {
  workoutId: string;
  localDate: string;
  setNumber: number;
  weightKg: number | null;
  reps: number | null;
}

/** Sets in order of their workouts' start (the query's order), grouped by workout: oldest first. */
function sessionsOf(lines: readonly SetLine[]): RatioSession[] {
  const byWorkout = new Map<string, { localDate: string; sets: RatioSession['sets'][number][] }>();
  for (const line of lines) {
    const session = byWorkout.get(line.workoutId) ?? { localDate: line.localDate, sets: [] };
    session.sets.push({ setNumber: line.setNumber, weightKg: line.weightKg, reps: line.reps });
    byWorkout.set(line.workoutId, session);
  }
  return [...byWorkout.values()];
}

/**
 * The `weight_reps` sets of live workouts dated from `from` to `to` that point to an exercise and match
 * `filter` (which may read `profiles`), oldest workout first.
 */
async function setLines(db: Reader, from: string, to: string, filter: SQL | undefined) {
  const rows = await db
    .select({
      userId: workoutSets.userId,
      exerciseId: workoutSets.exerciseId,
      workoutId: workouts.id,
      localDate: workouts.localDate,
      setNumber: workoutSets.setNumber,
      weightKg: workoutSets.weightKg,
      reps: workoutSets.reps,
    })
    .from(workoutSets)
    .innerJoin(workouts, eq(workouts.id, workoutSets.workoutId))
    .innerJoin(profiles, eq(profiles.id, workoutSets.userId))
    .where(
      and(
        isNull(workouts.deletedAt),
        eq(workoutSets.tracking, 'weight_reps'),
        isNotNull(workoutSets.exerciseId),
        gte(workouts.localDate, from),
        lte(workouts.localDate, to),
        filter,
      ),
    )
    .orderBy(asc(workouts.startedAt), asc(workoutSets.position), asc(workoutSets.setNumber));
  return rows.map((row) => ({ ...row, exerciseId: row.exerciseId! }));
}

const toReference = (row: typeof strengthReferences.$inferSelect): StrengthReference => ({
  exerciseId: row.exerciseId,
  sex: row.sex as StrengthReference['sex'],
  ageBand: row.ageBand,
  quantiles: row.quantiles,
  anchorExerciseId: row.anchorExerciseId,
  ratio: row.ratio,
  approximate: row.approximate,
});

const toCohort = (row: typeof strengthCohorts.$inferSelect): StrengthCohort => ({
  exerciseId: row.exerciseId,
  sex: row.sex as StrengthCohort['sex'],
  n: row.n,
  quantiles: row.quantiles,
  includesSynthetic: row.includesSynthetic,
  computedAt: row.computedAt.toISOString(),
});

/** The strength standing (spec 024): the setting, the user's lifts, references and cohorts. */
export function createStrengthStore(
  db: Db,
): Pick<
  Store,
  | 'getStrengthComparison'
  | 'setStrengthComparison'
  | 'listStrengthLifts'
  | 'listStrengthReferences'
  | 'listStrengthCohorts'
  | 'listCohortUsers'
  | 'saveStrengthCohort'
> {
  return {
    async getStrengthComparison(userId) {
      const [row] = await db
        .select({ enabled: profiles.compareStrength, group: profiles.strengthGroup })
        .from(profiles)
        .where(eq(profiles.id, userId));
      if (!row) return null;
      // The check constraint keeps `other` out of `strength_group`.
      return { enabled: row.enabled, group: row.group as 'female' | 'male' | null };
    },

    async setStrengthComparison(userId, comparison, at) {
      const updated = await db
        .update(profiles)
        .set({
          compareStrength: comparison.enabled,
          strengthGroup: comparison.group,
          updatedAt: at,
        })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      return updated.length > 0;
    },

    async listStrengthLifts(userId, from, to) {
      const lines = await setLines(db, from, to, eq(workoutSets.userId, userId));
      const ids = [...new Set(lines.map((l) => l.exerciseId))];
      if (ids.length === 0) return [];
      const names = await db
        .select({
          id: exercises.id,
          nameEs: exercises.nameEs,
          nameEn: exercises.nameEn,
          ownerId: exercises.ownerId,
        })
        .from(exercises)
        .where(
          and(
            inArray(exercises.id, ids),
            or(isNull(exercises.ownerId), eq(exercises.ownerId, userId)),
          ),
        );
      return names.map((exercise): StoredStrengthLift => ({
        exerciseId: exercise.id,
        nameEs: exercise.nameEs,
        nameEn: exercise.nameEn,
        custom: exercise.ownerId !== null,
        sessions: sessionsOf(lines.filter((l) => l.exerciseId === exercise.id)),
      }));
    },

    async listStrengthReferences(group, exerciseIds) {
      if (exerciseIds.length === 0) return [];
      const rows = await db
        .select()
        .from(strengthReferences)
        .where(
          and(
            eq(strengthReferences.sex, group),
            inArray(strengthReferences.exerciseId, [...exerciseIds]),
          ),
        );
      return rows.map(toReference);
    },

    async listStrengthCohorts(group, exerciseIds) {
      if (exerciseIds.length === 0) return [];
      const rows = await db
        .select()
        .from(strengthCohorts)
        .where(
          and(
            eq(strengthCohorts.sex, group),
            inArray(strengthCohorts.exerciseId, [...exerciseIds]),
          ),
        );
      return rows.map(toCohort);
    },

    async listCohortUsers(group, exerciseIds, from, to) {
      if (exerciseIds.length === 0) return [];
      // The group only: every other rule of the cohort is `cohortEligible`'s, in @pt/core.
      const inGroup = or(
        eq(profiles.sex, group),
        and(eq(profiles.sex, 'other'), eq(profiles.strengthGroup, group)),
      );
      const lines = await setLines(
        db,
        from,
        to,
        and(inArray(workoutSets.exerciseId, [...exerciseIds]), inGroup),
      );
      const userIds = [...new Set(lines.map((l) => l.userId))];
      if (userIds.length === 0) return [];
      const weightsFrom = addDays(from, -STRENGTH_LIMITS.bodyWeightWindowDays);
      const weightsTo = addDays(to, STRENGTH_LIMITS.bodyWeightWindowDays);
      const [people, consentRows, weightRows] = await Promise.all([
        db.select().from(profiles).where(inArray(profiles.id, userIds)),
        // The latest active health-data consent of each user.
        db
          .selectDistinctOn([consents.userId], {
            userId: consents.userId,
            version: consents.version,
          })
          .from(consents)
          .where(
            and(
              inArray(consents.userId, userIds),
              eq(consents.kind, 'health_data'),
              isNull(consents.revokedAt),
            ),
          )
          .orderBy(consents.userId, desc(consents.grantedAt)),
        db
          .select({
            userId: bodyMeasurements.userId,
            localDate: bodyMeasurements.localDate,
            weightKg: bodyMeasurements.weightKg,
          })
          .from(bodyMeasurements)
          .where(
            and(
              inArray(bodyMeasurements.userId, userIds),
              gte(bodyMeasurements.localDate, weightsFrom),
              lte(bodyMeasurements.localDate, weightsTo),
            ),
          ),
      ]);
      const consentOf = new Map(consentRows.map((c) => [c.userId, c.version]));
      return people.map((person): CohortUserRecord => {
        const own = lines.filter((l) => l.userId === person.id);
        const lifts: CohortUserRecord['lifts'] = {};
        for (const exerciseId of new Set(own.map((l) => l.exerciseId!))) {
          lifts[exerciseId] = sessionsOf(own.filter((l) => l.exerciseId === exerciseId));
        }
        return {
          userId: person.id,
          candidate: {
            birthDate: person.birthDate,
            sex: person.sex,
            strengthGroup: person.strengthGroup as 'female' | 'male' | null,
            safetyFlags: person.safetyFlags as CohortUserRecord['candidate']['safetyFlags'],
            compareStrength: person.compareStrength,
            consentVersion: consentOf.get(person.id) ?? null,
            synthetic: person.synthetic,
          },
          profileWeightKg: person.weightKg,
          weights: weightRows
            .filter((w) => w.userId === person.id)
            .map((w) => ({ localDate: w.localDate, weightKg: w.weightKg })),
          lifts,
        };
      });
    },

    async saveStrengthCohort(cohort, publish) {
      const computedAt = new Date(cohort.computedAt);
      const values = {
        n: cohort.n,
        quantiles: cohort.quantiles,
        includesSynthetic: cohort.includesSynthetic,
        computedAt,
      };
      await db
        .insert(strengthCohorts)
        .values({ exerciseId: cohort.exerciseId, sex: cohort.sex, ...values })
        .onConflictDoUpdate({
          target: [strengthCohorts.exerciseId, strengthCohorts.sex],
          set: publish ? values : { computedAt },
        });
    },
  };
}

/** "Comparaciones con otros usuarios" for "Descargar mis datos" (AC14); null without a profile. */
export async function exportStrengthComparison(db: Db, userId: string) {
  return createStrengthStore(db).getStrengthComparison(userId);
}
