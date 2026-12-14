import {
  STRENGTH_LIMITS,
  type Profile,
  type StrengthCohort,
  type StrengthComparison,
  type StrengthReference,
  type WeightEntry,
  type Workout,
} from '@pt/contracts';
import { addDays, type RatioSession } from '@pt/core';
import type { CohortUserRecord, StoredStrengthLift, Store } from '../deps';

/** What the strength standing needs from the rest of the fake store. */
export interface FakeStrengthHost {
  userIds(): string[];
  profile(userId: string): Profile | null;
  /** The latest active health-data consent's version, or null. */
  consentVersion(userId: string): string | null;
  /** Live workouts, any order. */
  liveWorkouts(userId: string): Workout[];
  weights(userId: string): WeightEntry[];
  /** A catalog exercise or one of the user's own (deleted included), or null. */
  exercise(
    userId: string,
    id: string,
  ): { nameEs: string; nameEn: string; ownerId: string | null } | null;
}

const DEFAULT_COMPARISON: StrengthComparison = { enabled: true, group: null };

/** The strength standing in memory (spec 024), with the database's rules. */
export class FakeStrengthStore implements Pick<
  Store,
  | 'getStrengthComparison'
  | 'setStrengthComparison'
  | 'listStrengthLifts'
  | 'listStrengthReferences'
  | 'listStrengthCohorts'
  | 'listCohortUsers'
  | 'saveStrengthCohort'
> {
  comparisons = new Map<string, StrengthComparison>();
  /** The dev seed's users (`profiles.synthetic`). */
  synthetic = new Set<string>();
  references: StrengthReference[] = [];
  cohorts: StrengthCohort[] = [];
  /** Every `saveStrengthCohort` call, in order. */
  saves: { cohort: StrengthCohort; publish: boolean }[] = [];

  constructor(private readonly host: FakeStrengthHost) {}

  /** The `weight_reps` sessions of each exercise from `from` to `to`, oldest first. */
  private sessions(userId: string, from: string, to: string): Map<string, RatioSession[]> {
    const byExercise = new Map<string, RatioSession[]>();
    const workouts = this.host
      .liveWorkouts(userId)
      .filter((w) => w.localDate >= from && w.localDate <= to)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    for (const workout of workouts) {
      // Two entries of one exercise in a workout are one session, as the database's grouping.
      const ofWorkout = new Map<string, RatioSession['sets'][number][]>();
      for (const exercise of workout.exercises) {
        if (exercise.exerciseId === null || exercise.tracking !== 'weight_reps') continue;
        const sets = ofWorkout.get(exercise.exerciseId) ?? [];
        for (const { setNumber, weightKg, reps } of exercise.sets) {
          sets.push({ setNumber, weightKg, reps });
        }
        ofWorkout.set(exercise.exerciseId, sets);
      }
      for (const [exerciseId, sets] of ofWorkout) {
        const list = byExercise.get(exerciseId) ?? [];
        list.push({ localDate: workout.localDate, sets });
        byExercise.set(exerciseId, list);
      }
    }
    return byExercise;
  }

  async getStrengthComparison(userId: string) {
    if (!this.host.profile(userId)) return null;
    return structuredClone(this.comparisons.get(userId) ?? DEFAULT_COMPARISON);
  }

  async setStrengthComparison(userId: string, comparison: StrengthComparison) {
    if (!this.host.profile(userId)) return false;
    this.comparisons.set(userId, structuredClone(comparison));
    return true;
  }

  async listStrengthLifts(userId: string, from: string, to: string) {
    const lifts: StoredStrengthLift[] = [];
    for (const [exerciseId, sessions] of this.sessions(userId, from, to)) {
      const exercise = this.host.exercise(userId, exerciseId);
      if (!exercise) continue;
      lifts.push({
        exerciseId,
        nameEs: exercise.nameEs,
        nameEn: exercise.nameEn,
        custom: exercise.ownerId !== null,
        sessions,
      });
    }
    return lifts;
  }

  async listStrengthReferences(group: StrengthReference['sex'], exerciseIds: readonly string[]) {
    return structuredClone(
      this.references.filter((r) => r.sex === group && exerciseIds.includes(r.exerciseId)),
    );
  }

  async listStrengthCohorts(group: StrengthCohort['sex'], exerciseIds: readonly string[]) {
    return structuredClone(
      this.cohorts.filter((c) => c.sex === group && exerciseIds.includes(c.exerciseId)),
    );
  }

  async listCohortUsers(
    group: StrengthCohort['sex'],
    exerciseIds: readonly string[],
    from: string,
    to: string,
  ) {
    const records: CohortUserRecord[] = [];
    for (const userId of this.host.userIds()) {
      const profile = this.host.profile(userId);
      if (!profile) continue;
      const comparison = this.comparisons.get(userId) ?? DEFAULT_COMPARISON;
      const inGroup =
        profile.sex === group || (profile.sex === 'other' && comparison.group === group);
      if (!inGroup) continue;
      const lifts: CohortUserRecord['lifts'] = {};
      for (const [exerciseId, sessions] of this.sessions(userId, from, to)) {
        if (exerciseIds.includes(exerciseId)) lifts[exerciseId] = sessions;
      }
      if (Object.keys(lifts).length === 0) continue;
      const weightsFrom = addDays(from, -STRENGTH_LIMITS.bodyWeightWindowDays);
      const weightsTo = addDays(to, STRENGTH_LIMITS.bodyWeightWindowDays);
      records.push({
        userId,
        candidate: {
          birthDate: profile.birthDate,
          sex: profile.sex,
          strengthGroup: comparison.group,
          safetyFlags: profile.safetyFlags,
          compareStrength: comparison.enabled,
          consentVersion: this.host.consentVersion(userId),
          synthetic: this.synthetic.has(userId),
        },
        profileWeightKg: profile.weightKg,
        weights: this.host
          .weights(userId)
          .filter((w) => w.localDate >= weightsFrom && w.localDate <= weightsTo)
          .map((w) => ({ localDate: w.localDate, weightKg: w.weightKg })),
        lifts,
      });
    }
    return records;
  }

  async saveStrengthCohort(cohort: StrengthCohort, publish: boolean) {
    this.saves.push({ cohort: structuredClone(cohort), publish });
    const stored = this.cohorts.find(
      (c) => c.exerciseId === cohort.exerciseId && c.sex === cohort.sex,
    );
    if (!stored) this.cohorts.push(structuredClone(cohort));
    else if (publish) Object.assign(stored, structuredClone(cohort));
    else stored.computedAt = cohort.computedAt;
  }

  export(userId: string) {
    return {
      strengthComparison: this.host.profile(userId)
        ? structuredClone(this.comparisons.get(userId) ?? DEFAULT_COMPARISON)
        : null,
    };
  }

  deleteUser(userId: string) {
    this.comparisons.delete(userId);
    this.synthetic.delete(userId);
  }
}
