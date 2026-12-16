import { AGE_BANDS, STRENGTH_LIMITS, type AgeBand, type Quantiles } from '@pt/contracts';
import {
  SAFETY_RULES,
  ageBand,
  computeAge,
  computeBmi,
  daysBetween,
  derivedQuantiles,
  isPlausible,
  plausibleMaxRatio,
  ratioAtPercentile,
  referencePercentile,
  strengthRatio,
  type RatioSession,
} from '@pt/core';
import { describe, expect, it } from 'vitest';
import {
  SYNTHETIC,
  sampleRatio,
  seedActions,
  syntheticEmail,
  syntheticPlan,
  type SeedLift,
  type SyntheticUser,
} from './strength-cohort-plan';

const TODAY = '2026-12-15';

const BENCH: Record<'female' | 'male', Quantiles> = {
  male: { '10': 0.8, '30': 0.93, '50': 1.06, '70': 1.2, '90': 1.48, '95': 1.62, '99': 1.9 },
  female: { '10': 0.45, '30': 0.53, '50': 0.6, '70': 0.7, '90': 0.85, '95': 0.95, '99': 1.1 },
};

/** The same table in every age band, older bands a little weaker. */
function references(
  table: Record<'female' | 'male', Quantiles>,
  only?: 'female' | 'male',
): SeedLift['references'] {
  const bands = (q: Quantiles) =>
    Object.fromEntries(
      AGE_BANDS.map((band, i) => [band, derivedQuantiles(q, 1 - 0.07 * i)]),
    ) as Record<AgeBand, Quantiles>;
  return only
    ? { [only]: bands(table[only]) }
    : { female: bands(table.female), male: bands(table.male) };
}

const scaled = (factor: number) => ({
  female: derivedQuantiles(BENCH.female, factor),
  male: derivedQuantiles(BENCH.male, factor),
});

const ANCHORS: SeedLift[] = [
  {
    exerciseId: 'a-bench',
    key: 'press-banca',
    label: 'Press banca',
    references: references(BENCH),
  },
  {
    exerciseId: 'a-squat',
    key: 'sentadilla',
    label: 'Sentadilla',
    references: references(scaled(1.3)),
  },
  {
    exerciseId: 'a-dead',
    key: 'peso-muerto',
    label: 'Peso muerto',
    references: references(scaled(1.5)),
  },
  { exerciseId: 'a-press', key: 'prensa', label: 'Prensa', references: references(scaled(2.2)) },
];
const DERIVED: SeedLift[] = Array.from({ length: 60 }, (_, i) => ({
  exerciseId: `d-${String(i).padStart(2, '0')}`,
  key: `derivado-${i}`,
  label: `Derivado ${i}`,
  references: references(scaled(0.1 + (i % 12) * 0.08)),
}));
const MEN_ONLY: SeedLift = {
  exerciseId: 'm-only',
  key: 'solo-hombres',
  label: 'Solo hombres',
  references: references(BENCH, 'male'),
};
const LIFTS = [...ANCHORS, ...DERIVED, MEN_ONLY];

const plan = syntheticPlan({ lifts: LIFTS, today: TODAY });

/** The sessions of a lift, as the API's cohort query groups them. */
function sessionsOf(user: SyntheticUser, exerciseId: string): RatioSession[] {
  return user.workouts
    .map((w) => ({
      localDate: w.localDate,
      sets: w.sets.filter((s) => s.exerciseId === exerciseId),
    }))
    .filter((s) => s.sets.length > 0);
}

const quantilesOf = (user: SyntheticUser, lift: SeedLift): Quantiles =>
  lift.references[user.sex]![ageBand(user.birthDate, TODAY)]!;

describe('the synthetic users of the dev seed (spec 024 AC16)', () => {
  it('plans 400 people, half women and half men, with their own reserved emails', () => {
    expect(plan).toHaveLength(SYNTHETIC.count);
    expect(plan.filter((u) => u.sex === 'female')).toHaveLength(200);
    expect(plan.map((u) => u.email)).toEqual(plan.map((_, i) => syntheticEmail(i)));
    expect(syntheticEmail(7)).toBe('synthetic-024-007@example.test');
  });

  it('plans the same people on every run, whatever the order of the lifts', () => {
    expect(syntheticPlan({ lifts: [...LIFTS].reverse(), today: TODAY })).toEqual(plan);
  });

  it('plans adults with a body the cohort accepts (no low-BMI flag) and the profile checks pass', () => {
    for (const user of plan) {
      expect(computeAge(user.birthDate, TODAY)).toBeGreaterThanOrEqual(19);
      expect(computeAge(user.birthDate, TODAY)).toBeLessThan(70);
      expect(computeBmi(user.weightKg, user.heightCm)).toBeGreaterThan(SAFETY_RULES.minBmi.under70);
      expect(user.heightCm).toBeGreaterThanOrEqual(120);
      expect(user.heightCm).toBeLessThanOrEqual(230);
      expect(user.weightKg).toBeGreaterThanOrEqual(30);
      expect(user.weightKg).toBeLessThanOrEqual(300);
    }
    // Every age band has people.
    const bands = new Set(plan.map((u) => ageBand(u.birthDate, TODAY)));
    expect([...bands].sort()).toEqual([...AGE_BANDS].sort());
  });

  it('gives every lift with a reference at least 60 users of each sex, with 2 sessions each', () => {
    for (const lift of LIFTS) {
      for (const sex of ['female', 'male'] as const) {
        const doing = plan.filter(
          (u) =>
            u.sex === sex && sessionsOf(u, lift.exerciseId).length >= STRENGTH_LIMITS.minSessions,
        );
        if (lift === MEN_ONLY && sex === 'female') expect(doing).toHaveLength(0);
        else expect(doing.length).toBeGreaterThanOrEqual(SYNTHETIC.minUsersPerLift);
      }
    }
    // The bench press is done by most of them, a derived lift by fewer.
    const bench = plan.filter((u) => sessionsOf(u, 'a-bench').length > 0).length;
    expect(bench).toBeGreaterThan(330);
  });

  it('writes sets the workout checks accept, in the window and before today', () => {
    // One assertion at the end: an expect per set (about 100 000 of them) is slow on CI.
    const broken: string[] = [];
    for (const user of plan) {
      for (const workout of user.workouts) {
        const where = `${user.email} ${workout.localDate}`;
        const age = daysBetween(workout.localDate, TODAY);
        if (age <= 0 || age >= STRENGTH_LIMITS.windowDays) broken.push(`${where}: ${age} days ago`);
        if (workout.minutes > 600) broken.push(`${where}: ${workout.minutes} minutes`);
        const keys = workout.sets.map((s) => `${s.position}:${s.setNumber}`);
        if (new Set(keys).size !== keys.length) broken.push(`${where}: repeated set keys`);
        for (const s of workout.sets) {
          if (s.reps < 1 || s.reps > STRENGTH_LIMITS.rankingRepsMax) {
            broken.push(`${where}: ${s.reps} reps`);
          }
          if (s.weightKg <= 0 || s.weightKg > 500 || !Number.isInteger(s.weightKg * 2)) {
            broken.push(`${where}: ${s.weightKg} kg`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("samples each user's ratio from the reference of their sex and age band", () => {
    for (const lift of ANCHORS) {
      for (const sex of ['female', 'male'] as const) {
        const percentiles: number[] = [];
        for (const user of plan.filter((u) => u.sex === sex)) {
          const sessions = sessionsOf(user, lift.exerciseId);
          if (sessions.length === 0) continue;
          const reference = quantilesOf(user, lift);
          const ratio = strengthRatio({
            sessions,
            weights: [],
            profileWeightKg: user.weightKg,
            today: TODAY,
            maxRatio: plausibleMaxRatio(reference, null),
          });
          expect(ratio?.plausible).toBe(true);
          expect(isPlausible(ratio!.ratio, plausibleMaxRatio(reference, null))).toBe(true);
          // The second session's top set is the best one.
          expect(ratio!.bestDate).toBe(sessions.at(-1)!.localDate);
          percentiles.push(referencePercentile(ratio!.ratio, reference).value);
        }
        percentiles.sort((a, b) => a - b);
        const at = (q: number) => percentiles[Math.floor(q * (percentiles.length - 1))]!;
        expect(at(0.5)).toBeGreaterThanOrEqual(42);
        expect(at(0.5)).toBeLessThanOrEqual(58);
        expect(at(0.25)).toBeLessThan(35);
        expect(at(0.75)).toBeGreaterThan(65);
      }
    }
  });
});

describe('sampleRatio', () => {
  it("is the reference's own curve inside its points", () => {
    for (const p of [10, 33, 50, 90, 99]) {
      expect(sampleRatio(BENCH.male, p)).toBe(ratioAtPercentile(BENCH.male, p));
    }
  });

  it('extends the first and the last segment outside them, on the same log scale', () => {
    // The 10th is 0.8 and the 30th 0.93: the 1st follows the same slope below the 10th.
    expect(sampleRatio(BENCH.male, 1)).toBeCloseTo(0.8 * (0.93 / 0.8) ** -0.45, 10);
    expect(sampleRatio(BENCH.male, 1)).toBeLessThan(0.8);
    expect(sampleRatio({ '10': 1, '90': 2 }, 95)).toBeGreaterThan(2);
    expect(sampleRatio({ '10': 1, '20': 1 }, 5)).toBe(1);
  });
});

describe('what a run of the seed does (AC16: a second run changes nothing)', () => {
  const few = plan.slice(0, 3);
  const ids = new Map(few.map((u, i) => [u.email, `id-${i}`]));

  it('creates everyone on the first run', () => {
    const actions = seedActions(
      few,
      { authIdByEmail: new Map(), profileIds: new Set(), consentByUser: new Map() },
      'v2',
    );
    expect(actions).toEqual({ create: few, complete: [], reconsent: [] });
  });

  it('does nothing once everyone is there with the current consent', () => {
    const actions = seedActions(
      few,
      {
        authIdByEmail: ids,
        profileIds: new Set(ids.values()),
        consentByUser: new Map([...ids.values()].map((id) => [id, 'v2'])),
      },
      'v2',
    );
    expect(actions).toEqual({ create: [], complete: [], reconsent: [] });
  });

  it('completes a user an earlier run left without a profile and renews an old consent', () => {
    const actions = seedActions(
      few,
      {
        authIdByEmail: ids,
        profileIds: new Set(['id-0', 'id-1']),
        consentByUser: new Map([
          ['id-0', 'v2'],
          ['id-1', 'v1'],
        ]),
      },
      'v2',
    );
    expect(actions).toEqual({
      create: [],
      complete: [{ id: 'id-2', user: few[2] }],
      reconsent: ['id-1'],
    });
  });
});
