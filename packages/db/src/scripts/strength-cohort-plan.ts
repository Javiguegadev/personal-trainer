/**
 * The synthetic users of the dev seed (spec 024 AC16): 400 people, half women and half men, each with a
 * profile and gym sessions whose strength ratios are sampled from the reference distribution of their
 * sex and age band, so the app's cohorts look like the reference until real users arrive. Pure and
 * seeded: every run plans the same people with the same emails, so the seed is idempotent.
 */
import type { AgeBand, Goal, Quantiles } from '@pt/contracts';
import { SAFETY_RULES, addDays, ageBand, ratioAtPercentile } from '@pt/core';
import { ANCHOR_KEYS } from '../knowledge/strength/build';

export const SYNTHETIC = {
  count: 400,
  seed: 24,
  /** Every lift with a reference gets at least this many users of each sex (the cohort needs 50). */
  minUsersPerLift: 60,
  /** Exercises in one session; each group of them is done twice (the cohort needs 2 sessions). */
  liftsPerSession: 5,
} as const;

/** Every synthetic email (a reserved domain, so never a real person), as SQL `like` reads it. */
export const SYNTHETIC_EMAIL_LIKE = 'synthetic-024-%@example.test';

export const syntheticEmail = (index: number): string =>
  `synthetic-024-${String(index).padStart(3, '0')}@example.test`;

export type SyntheticSex = 'female' | 'male';

/** A lift with a reference, as the seed reads it from `strength_references` and `exercises`. */
export interface SeedLift {
  exerciseId: string;
  key: string | null;
  /** The exercise's Spanish name: the set's label snapshot. */
  label: string;
  references: Partial<Record<SyntheticSex, Partial<Record<AgeBand, Quantiles>>>>;
}

export interface SyntheticSet {
  exerciseId: string;
  label: string;
  /** Order of the exercise in the session, from 0. */
  position: number;
  /** Order of the set within the exercise, from 1. */
  setNumber: number;
  reps: number;
  weightKg: number;
}

export interface SyntheticWorkout {
  localDate: string;
  minutes: number;
  sets: SyntheticSet[];
}

export interface SyntheticUser {
  email: string;
  sex: SyntheticSex;
  birthDate: string;
  heightCm: number;
  weightKg: number;
  goal: Goal;
  workouts: SyntheticWorkout[];
}

/** The share of users who do each anchor; any other lift is done by 30–55 % of them. */
const ANCHOR_SHARE: Record<string, number> = {
  'press-banca': 0.9,
  sentadilla: 0.75,
  'peso-muerto': 0.65,
  prensa: 0.6,
};
const DERIVED_SHARE = { min: 0.3, max: 0.55 };

/** Ages of people who train in a gym, most of them young. */
const AGES: readonly { share: number; min: number; max: number }[] = [
  { share: 0.42, min: 19, max: 29 },
  { share: 0.3, min: 30, max: 39 },
  { share: 0.16, min: 40, max: 49 },
  { share: 0.08, min: 50, max: 59 },
  { share: 0.04, min: 60, max: 69 },
];

const BODY: Record<SyntheticSex, { height: [number, number]; weight: [number, number] }> = {
  female: { height: [164, 6.5], weight: [64, 9] },
  male: { height: [177, 7], weight: [80, 11] },
};
/** No one is near the low-BMI flag (`SAFETY_RULES.minBmi`): it would leave them out of the cohort. */
const BMI = { min: SAFETY_RULES.minBmi.under70 + 1, max: 33 };

const GOALS: readonly { share: number; goal: Goal }[] = [
  { share: 0.5, goal: 'maintain' },
  { share: 0.3, goal: 'gain' },
  { share: 0.2, goal: 'lose' },
];

/** A user's lifts sit around one level of their own (strong people are strong at most lifts). */
const LEVEL_SPREAD = 10;

type Random = () => number;

/** Mulberry32: a small seeded generator, so every run plans the same users. */
function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random: Random, min: number, max: number): number =>
  min + Math.floor(random() * (max - min + 1));

function normal(random: Random, mean: number, sd: number): number {
  const u = 1 - random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

function pick<T extends { share: number }>(random: Random, options: readonly T[]): T {
  let r = random();
  for (const option of options) {
    r -= option.share;
    if (r < 0) return option;
  }
  return options.at(-1)!;
}

const clamp = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));
const half = (kg: number): number => Math.round(kg * 2) / 2;
const tenth = (x: number): number => Math.round(x * 10) / 10;

/**
 * The ratio at a percentile: the reference's own curve inside its points, the first or the last
 * segment extended on the same log scale outside them (a reference from the 10th would otherwise pile
 * every weaker user on its 10th).
 */
export function sampleRatio(quantiles: Quantiles, percentile: number): number {
  const points = Object.entries(quantiles)
    .map(([key, ratio]) => ({ percentile: Number(key), ratio }))
    .sort((a, b) => a.percentile - b.percentile);
  const first = points[0]!;
  const last = points.at(-1)!;
  const outside =
    percentile < first.percentile
      ? [first, points[1]!]
      : percentile > last.percentile
        ? [points.at(-2)!, last]
        : null;
  if (!outside) return ratioAtPercentile(quantiles, percentile);
  const [a, b] = outside as [(typeof points)[number], (typeof points)[number]];
  if (a.ratio === b.ratio || a.percentile === b.percentile)
    return percentile < first.percentile ? first.ratio : last.ratio;
  const t = (percentile - a.percentile) / (b.percentile - a.percentile);
  return Math.exp(Math.log(a.ratio) + t * Math.log(b.ratio / a.ratio));
}

interface Person {
  sex: SyntheticSex;
  birthDate: string;
  band: AgeBand;
  heightCm: number;
  weightKg: number;
  goal: Goal;
  /** The person's latent percentile. */
  level: number;
  lifts: Set<SeedLift>;
}

function person(random: Random, sex: SyntheticSex, today: string): Omit<Person, 'lifts'> {
  const ages = pick(random, AGES);
  const age = between(random, ages.min, ages.max);
  // Up to 300 days past a birthday: the age stays `age` whatever today is.
  const birthDate = addDays(today, -(Math.round(age * 365.25) + between(random, 1, 300)));
  const body = BODY[sex];
  const heightCm = Math.round(clamp(normal(random, ...body.height), 145, 205));
  const m2 = (heightCm / 100) ** 2;
  const weightKg = tenth(clamp(normal(random, ...body.weight), BMI.min * m2, BMI.max * m2));
  return {
    sex,
    birthDate,
    band: ageBand(birthDate, today),
    heightCm,
    weightKg,
    goal: pick(random, GOALS).goal,
    level: random() * 100,
  };
}

const referenceOf = (lift: SeedLift, p: Pick<Person, 'sex' | 'band'>): Quantiles | undefined =>
  lift.references[p.sex]?.[p.band];

/**
 * AC16: the synthetic users, for `today`. Every lift with a reference is done by at least
 * `minUsersPerLift` users of each sex that has a reference for it, in two sessions; the top set of the
 * second session is the user's best, at the ratio sampled for them.
 */
export function syntheticPlan(input: {
  lifts: readonly SeedLift[];
  today: string;
  count?: number;
  seed?: number;
}): SyntheticUser[] {
  const random = seeded(input.seed ?? SYNTHETIC.seed);
  const count = input.count ?? SYNTHETIC.count;
  const anchors: readonly string[] = ANCHOR_KEYS;
  const lifts = [...input.lifts].sort(
    (a, b) =>
      Number(!anchors.includes(a.key ?? '')) - Number(!anchors.includes(b.key ?? '')) ||
      (a.key ?? '').localeCompare(b.key ?? '') ||
      a.exerciseId.localeCompare(b.exerciseId),
  );
  const share = new Map(
    lifts.map((lift) => [
      lift,
      ANCHOR_SHARE[lift.key ?? ''] ??
        DERIVED_SHARE.min + random() * (DERIVED_SHARE.max - DERIVED_SHARE.min),
    ]),
  );

  const people: Person[] = [];
  for (let i = 0; i < count; i++) {
    const base = person(random, i % 2 === 0 ? 'female' : 'male', input.today);
    const own = lifts.filter((lift) => random() < share.get(lift)! && referenceOf(lift, base));
    people.push({ ...base, lifts: new Set(own) });
  }

  // Top up: enough users of each sex in every lift, picked by the seeded generator.
  for (const lift of lifts) {
    for (const sex of ['female', 'male'] as const) {
      const able = people.filter((p) => p.sex === sex && referenceOf(lift, p));
      let doing = able.filter((p) => p.lifts.has(lift)).length;
      const idle = able.filter((p) => !p.lifts.has(lift));
      while (doing < SYNTHETIC.minUsersPerLift && idle.length > 0) {
        const [chosen] = idle.splice(between(random, 0, idle.length - 1), 1);
        chosen!.lifts.add(lift);
        doing++;
      }
    }
  }

  return people.map((p, index) => ({
    email: syntheticEmail(index),
    sex: p.sex,
    birthDate: p.birthDate,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    goal: p.goal,
    workouts: workoutsOf(random, p, lifts, input.today),
  }));
}

/** The person's lifts in groups of `liftsPerSession`, each group done twice 3–21 days apart. */
function workoutsOf(
  random: Random,
  p: Person,
  lifts: readonly SeedLift[],
  today: string,
): SyntheticWorkout[] {
  const own = lifts.filter((lift) => p.lifts.has(lift));
  const workouts: SyntheticWorkout[] = [];
  for (let start = 0; start < own.length; start += SYNTHETIC.liftsPerSession) {
    const group = own.slice(start, start + SYNTHETIC.liftsPerSession);
    // Within the 365-day window and before today: the first from 330 to 30 days ago.
    const first = addDays(today, -between(random, 30, 330));
    const second = addDays(first, between(random, 3, 21));
    const targets = group.map((lift) => {
      const percentile = clamp(normal(random, p.level, LEVEL_SPREAD), 1, 99);
      return sampleRatio(referenceOf(lift, p)!, percentile) * p.weightKg;
    });
    // The first session a little lighter, the second at the user's best.
    for (const [localDate, effort] of [
      [first, 0.95],
      [second, 1],
    ] as const) {
      const sets = group.flatMap((lift, position): SyntheticSet[] => {
        const reps = between(random, 2, 8);
        // Epley: the top set's estimated 1RM is the target.
        const top = clamp(half((targets[position]! * effort) / (1 + reps / 30)), 1, 500);
        const warmUp = Math.max(0.5, half(top * 0.55));
        const common = { exerciseId: lift.exerciseId, label: lift.label, position };
        return [
          { ...common, setNumber: 1, reps: 10, weightKg: warmUp },
          { ...common, setNumber: 2, reps, weightKg: top },
        ];
      });
      workouts.push({ localDate, minutes: 30 + 8 * group.length, sets });
    }
  }
  return workouts;
}

/** The synthetic users already in the database, by what the seed has done for each. */
export interface ExistingSynthetic {
  authIdByEmail: ReadonlyMap<string, string>;
  /** The ids with a profile (the profile, its consent and its workouts are written together). */
  profileIds: ReadonlySet<string>;
  /** The version of each user's latest active health-data consent. */
  consentByUser: ReadonlyMap<string, string>;
}

export interface SeedActions {
  /** No auth user yet. */
  create: SyntheticUser[];
  /** An auth user without a profile: an earlier run stopped half way. */
  complete: { id: string; user: SyntheticUser }[];
  /** A profile whose consent is not the current one: the cohort would leave them out. */
  reconsent: string[];
}

/** What a run must do (AC16): nothing at all once every planned user is there with the consent. */
export function seedActions(
  plan: readonly SyntheticUser[],
  existing: ExistingSynthetic,
  consentVersion: string,
): SeedActions {
  const actions: SeedActions = { create: [], complete: [], reconsent: [] };
  for (const user of plan) {
    const id = existing.authIdByEmail.get(user.email);
    if (!id) actions.create.push(user);
    else if (!existing.profileIds.has(id)) actions.complete.push({ id, user });
    else if (existing.consentByUser.get(id) !== consentVersion) actions.reconsent.push(id);
  }
  return actions;
}
