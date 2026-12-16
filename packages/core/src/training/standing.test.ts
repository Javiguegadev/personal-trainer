import {
  CONSENT_VERSION,
  type Quantiles,
  type StrengthCohort,
  type StrengthReference,
  type WorkoutSet,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  ageBand,
  appPercentile,
  blendWeight,
  blendedPercentile,
  buildStrengthStanding,
  cohortEligible,
  cohortGroup,
  cohortQuantiles,
  cohortTable,
  derivedQuantiles,
  effectiveStatus,
  isPlausible,
  shouldRepublish,
  leagueOf,
  leagueRanges,
  overallLeague,
  percentileTable,
  plausibleMaxRatio,
  ratioAtPercentile,
  referencePercentile,
  standingStatus,
  strengthRatio,
  tablePercentile,
  type CohortCandidate,
  type StandingInput,
} from './standing';

const set = (weightKg: number | null, reps: number | null, setNumber = 1): WorkoutSet => ({
  reps,
  weightKg,
  durationS: null,
  distanceM: null,
  restS: null,
  setNumber,
});

/** ACSM / Cooper-like bench press deciles for men of 20–29 (test values only). */
const BENCH_MEN: Quantiles = {
  '10': 0.8,
  '20': 0.88,
  '30': 0.93,
  '40': 0.99,
  '50': 1.06,
  '60': 1.14,
  '70': 1.22,
  '80': 1.32,
  '90': 1.48,
};

/** Evenly spread ratios, for cohort quantiles: 0.51, 0.52 … */
const spread = (n: number, from = 0.5, step = 0.01) =>
  Array.from({ length: n }, (_, i) => Math.round((from + step * (i + 1)) * 100) / 100);

describe('strengthRatio (AC6)', () => {
  const today = '2026-12-14';

  it('takes the best estimated 1RM of the last 365 days from sets of 1–10 reps', () => {
    const result = strengthRatio({
      sessions: [
        { localDate: '2026-12-10', sets: [set(85, 5), set(80, 8, 2)] },
        // 11 reps would estimate more (100 × 1.37), but the ranking reads 1–10 reps only.
        { localDate: '2026-12-01', sets: [set(100, 11)] },
      ],
      weights: [{ localDate: '2026-12-09', weightKg: 80 }],
      profileWeightKg: 90,
      today,
    });
    // 85 × (1 + 5/30) = 99.17 → 99 kg; 80 × (1 + 8/30) = 101.33 → 101.5 kg.
    expect(result).toEqual({
      bestE1rmKg: 101.5,
      bestDate: '2026-12-10',
      bestSet: { weightKg: 80, reps: 8 },
      bodyWeightKg: 80,
      ratio: 1.27,
      plausible: true,
      implausibleSet: false,
    });
  });

  it('counts a set 364 days old and leaves out one of 365 days', () => {
    const at = (localDate: string) =>
      strengthRatio({
        sessions: [{ localDate, sets: [set(100, 1)] }],
        weights: [],
        profileWeightKg: 80,
        today,
      });
    expect(at('2025-12-15')?.bestE1rmKg).toBe(100);
    expect(at('2025-12-14')).toBeNull();
    // A set dated after today (another time zone) is not in the window either.
    expect(at('2026-12-15')).toBeNull();
  });

  it('keeps the first time a best was reached on a tie', () => {
    const result = strengthRatio({
      sessions: [
        { localDate: '2026-12-10', sets: [set(100, 1)] },
        { localDate: '2026-11-10', sets: [set(100, 1)] },
      ],
      weights: [],
      profileWeightKg: 80,
      today,
    });
    expect(result?.bestDate).toBe('2026-11-10');
  });

  it('uses the weight log entry closest to the date within ±30 days, the earlier on a tie', () => {
    const run = (weights: { localDate: string; weightKg: number }[]) =>
      strengthRatio({
        sessions: [{ localDate: '2026-12-10', sets: [set(100, 1)] }],
        weights,
        profileWeightKg: 90,
        today,
      });
    expect(
      run([
        { localDate: '2026-12-05', weightKg: 78 },
        { localDate: '2026-12-12', weightKg: 79 },
      ])?.bodyWeightKg,
    ).toBe(79);
    expect(
      run([
        { localDate: '2026-12-08', weightKg: 78 },
        { localDate: '2026-12-12', weightKg: 79 },
      ])?.bodyWeightKg,
    ).toBe(78);
    // 31 days away: the profile weight.
    expect(run([{ localDate: '2026-11-09', weightKg: 70 }])).toMatchObject({
      bodyWeightKg: 90,
      ratio: 1.11,
    });
    expect(run([{ localDate: '2026-11-10', weightKg: 70 }])?.bodyWeightKg).toBe(70);
  });

  it('is null without a set of 1–10 reps with weight in the window', () => {
    expect(
      strengthRatio({
        sessions: [{ localDate: '2026-12-10', sets: [set(null, 5), set(60, 12), set(0, 5)] }],
        weights: [],
        profileWeightKg: 80,
        today,
      }),
    ).toBeNull();
  });
});

describe('ageBand', () => {
  it('maps ages to the bands of the norms, 18–19 with 20–29', () => {
    const today = '2026-12-14';
    expect(ageBand('2008-12-14', today)).toBe('18-29');
    expect(ageBand('1997-12-15', today)).toBe('18-29');
    expect(ageBand('1996-12-14', today)).toBe('30-39');
    expect(ageBand('1977-01-01', today)).toBe('40-49');
    expect(ageBand('1970-01-01', today)).toBe('50-59');
    expect(ageBand('1960-01-01', today)).toBe('60+');
  });
});

describe('referencePercentile (AC7)', () => {
  it('returns the point itself at a point', () => {
    expect(referencePercentile(1.06, BENCH_MEN)).toEqual({ value: 50, bound: 'exact' });
    expect(referencePercentile(0.8, BENCH_MEN)).toEqual({ value: 10, bound: 'exact' });
    expect(referencePercentile(1.48, BENCH_MEN)).toEqual({ value: 90, bound: 'exact' });
  });

  it('interpolates on a log scale: the geometric mean of two points is half way', () => {
    expect(referencePercentile(Math.sqrt(1.06 * 1.14), BENCH_MEN)).toEqual({
      value: 55,
      bound: 'exact',
    });
    // Half way between 0.5 and 2 on a log scale is 1 (a linear scale would give 37 %).
    expect(referencePercentile(1, { '10': 0.5, '90': 2 })).toEqual({ value: 50, bound: 'exact' });
  });

  it('works with any points, quartiles too', () => {
    const quartiles = { '25': 0.9, '50': 1, '75': 1.2 };
    expect(referencePercentile(1, quartiles)).toEqual({ value: 50, bound: 'exact' });
    expect(referencePercentile(Math.pow(1.2, 0.4), quartiles)).toEqual({
      value: 60,
      bound: 'exact',
    });
  });

  it('says below or above outside the extreme points', () => {
    expect(referencePercentile(0.79, BENCH_MEN)).toEqual({ value: 10, bound: 'below' });
    expect(referencePercentile(1.49, BENCH_MEN)).toEqual({ value: 90, bound: 'above' });
  });

  it('takes the highest point of a flat stretch', () => {
    const flat = { '40': 1, '41': 1.05, '42': 1.05, '43': 1.1 };
    expect(appPercentile(1.05, flat)).toEqual({ value: 42, bound: 'exact' });
    expect(appPercentile(1.02, flat).value).toBe(40);
    expect(appPercentile(1.08, flat).value).toBe(43);
  });
});

describe('blendWeight and blendedPercentile (AC7, Assumptions)', () => {
  /** An app cohort whose median is the reference's 70th percentile (1.22). */
  const app: Quantiles = { '5': 0.85, '30': 1.06, '50': 1.22, '95': 1.6 };

  it('weighs the app 0 below 50 users, then n / (n + 500)', () => {
    expect(blendWeight(0)).toBe(0);
    expect(blendWeight(49)).toBe(0);
    expect(blendWeight(50)).toBeCloseTo(50 / 550);
    expect(blendWeight(500)).toBe(0.5);
    expect(blendWeight(5000)).toBeCloseTo(0.909, 3);
  });

  it('n = 0: the reference alone', () => {
    expect(blendedPercentile(1.06, BENCH_MEN, { n: 0, quantiles: null })).toEqual({
      percentile: { value: 50, bound: 'exact' },
      appWeight: 0,
    });
  });

  it('n = 49: the reference alone', () => {
    expect(blendedPercentile(1.06, BENCH_MEN, { n: 49, quantiles: app })).toEqual({
      percentile: { value: 50, bound: 'exact' },
      appWeight: 0,
    });
  });

  it('n = 500: half and half', () => {
    // Reference 70, app 50 → 60.
    expect(blendedPercentile(1.22, BENCH_MEN, { n: 500, quantiles: app })).toEqual({
      percentile: { value: 60, bound: 'exact' },
      appWeight: 0.5,
    });
  });

  it('no reference and n ≥ 50: the app alone', () => {
    expect(blendedPercentile(1.22, null, { n: 50, quantiles: app })).toEqual({
      percentile: { value: 50, bound: 'exact' },
      appWeight: 1,
    });
  });

  it('no reference and n < 50: none', () => {
    expect(blendedPercentile(1.22, null, { n: 49, quantiles: null })).toEqual({
      percentile: null,
      appWeight: 0,
    });
  });

  it('is below or above only when both parts are', () => {
    const both = blendedPercentile(0.7, BENCH_MEN, { n: 500, quantiles: app });
    expect(both.percentile).toEqual({ value: 8, bound: 'below' });
    // 0.82: inside the reference (12.6), below the app (5) → 8.8, exact.
    expect(blendedPercentile(0.82, BENCH_MEN, { n: 500, quantiles: app }).percentile).toEqual({
      value: 9,
      bound: 'exact',
    });
    expect(blendedPercentile(1.7, BENCH_MEN, { n: 500, quantiles: app }).percentile).toEqual({
      value: 93,
      bound: 'above',
    });
  });
});

describe('percentileTable and tablePercentile (Assumptions, AC15)', () => {
  const app: Quantiles = { '5': 0.85, '30': 1.06, '50': 1.22, '51': 1.22, '95': 1.6 };

  it('gives on the device the same percentile as the blend, at any ratio', () => {
    for (const cohort of [
      { n: 0, quantiles: null },
      { n: 120, quantiles: app },
      { n: 500, quantiles: app },
    ]) {
      const table = percentileTable(BENCH_MEN, cohort);
      expect(table).not.toBeNull();
      for (let ratio = 0.6; ratio <= 1.8; ratio += 0.013) {
        expect(tablePercentile(ratio, table!)).toEqual(
          blendedPercentile(ratio, BENCH_MEN, cohort).percentile,
        );
      }
    }
  });

  it('is the app table alone without a reference, and null without both', () => {
    const table = percentileTable(null, { n: 80, quantiles: app });
    expect(table?.[0]).toEqual({ ratio: 0.85, percentile: 5 });
    expect(table?.at(-1)).toEqual({ ratio: 1.6, percentile: 95 });
    expect(percentileTable(null, { n: 30, quantiles: null })).toBeNull();
  });

  it('never falls as the ratio rises', () => {
    const table = percentileTable(BENCH_MEN, { n: 500, quantiles: app })!;
    for (let i = 1; i < table.length; i++) {
      expect(table[i]!.ratio).toBeGreaterThanOrEqual(table[i - 1]!.ratio);
      expect(table[i]!.percentile).toBeGreaterThanOrEqual(table[i - 1]!.percentile);
    }
  });
});

describe('ratioAtPercentile (AC16, the synthetic users)', () => {
  it('returns the point itself at a point', () => {
    expect(ratioAtPercentile(BENCH_MEN, 50)).toBe(1.06);
    expect(ratioAtPercentile(BENCH_MEN, 90)).toBe(1.48);
  });

  it('is the inverse of referencePercentile on a log scale', () => {
    expect(ratioAtPercentile({ '10': 0.5, '90': 2 }, 50)).toBeCloseTo(1, 10);
    for (const p of [12, 37, 55, 81]) {
      expect(referencePercentile(ratioAtPercentile(BENCH_MEN, p), BENCH_MEN)).toEqual({
        value: p,
        bound: 'exact',
      });
    }
  });

  it('stays at the extreme points outside them', () => {
    expect(ratioAtPercentile(BENCH_MEN, 3)).toBe(0.8);
    expect(ratioAtPercentile(BENCH_MEN, 99)).toBe(1.48);
  });
});

describe('derivedQuantiles (AC7)', () => {
  it('is the anchor table times the ratio', () => {
    expect(derivedQuantiles({ '10': 0.8, '50': 1.06, '90': 1.48 }, 0.62)).toEqual({
      '10': 0.496,
      '50': 0.657,
      '90': 0.918,
    });
  });
});

describe('leagueOf and overallLeague (AC11)', () => {
  it('gives the thresholds of "Ligas", matching leagueOf (AC12)', () => {
    const ranges = leagueRanges();
    expect(ranges).toEqual([
      { league: 'bronze', from: 0, to: 19 },
      { league: 'silver', from: 20, to: 39 },
      { league: 'gold', from: 40, to: 59 },
      { league: 'platinum', from: 60, to: 79 },
      { league: 'diamond', from: 80, to: 94 },
      { league: 'elite', from: 95, to: null },
    ]);
    for (const { league, from, to } of ranges) {
      expect(leagueOf(from)).toBe(league);
      if (to !== null) expect(leagueOf(to)).toBe(league);
    }
  });

  it('maps the boundaries', () => {
    expect(leagueOf(0)).toBe('bronze');
    expect(leagueOf(19)).toBe('bronze');
    expect(leagueOf(20)).toBe('silver');
    expect(leagueOf(39)).toBe('silver');
    expect(leagueOf(40)).toBe('gold');
    expect(leagueOf(60)).toBe('platinum');
    expect(leagueOf(80)).toBe('diamond');
    expect(leagueOf(94)).toBe('diamond');
    expect(leagueOf(95)).toBe('elite');
    expect(leagueOf(100)).toBe('elite');
  });

  it('takes the mean of the best three', () => {
    expect(
      overallLeague([
        { exerciseId: 'a', percentile: 90 },
        { exerciseId: 'b', percentile: 70 },
        { exerciseId: 'c', percentile: 50 },
        { exerciseId: 'd', percentile: 95 },
      ]),
    ).toEqual({ league: 'diamond', percentile: 85, exerciseIds: ['d', 'a', 'b'] });
  });

  it('counts one or two lifts when that is all there is, and none without', () => {
    expect(overallLeague([{ exerciseId: 'a', percentile: 39 }])).toEqual({
      league: 'silver',
      percentile: 39,
      exerciseIds: ['a'],
    });
    expect(
      overallLeague([
        { exerciseId: 'a', percentile: 39 },
        { exerciseId: 'b', percentile: 42 },
      ]),
    ).toEqual({ league: 'gold', percentile: 41, exerciseIds: ['b', 'a'] });
    expect(overallLeague([])).toBeNull();
  });
});

describe('cohortEligible and cohortTable (AC8)', () => {
  const today = '2026-12-14';
  const candidate: CohortCandidate = {
    birthDate: '1995-03-01',
    sex: 'male',
    strengthGroup: null,
    safetyFlags: [],
    compareStrength: true,
    consentVersion: CONSENT_VERSION,
    synthetic: false,
    sessions: 2,
  };
  const options = { today, includeSynthetic: false };

  it('takes an adult with two sessions, comparisons on and the current consent', () => {
    expect(cohortEligible(candidate, options)).toBe(true);
  });

  it('leaves out a 17-year-old', () => {
    expect(cohortEligible({ ...candidate, birthDate: '2009-01-01' }, options)).toBe(false);
  });

  it('leaves out ed_soft_stop, low_bmi, low_target_bmi and teen_limited', () => {
    for (const flag of ['ed_soft_stop', 'low_bmi', 'low_target_bmi', 'teen_limited'] as const) {
      expect(cohortEligible({ ...candidate, safetyFlags: [flag] }, options)).toBe(false);
    }
    expect(cohortEligible({ ...candidate, safetyFlags: ['injury'] }, options)).toBe(true);
  });

  it('leaves out a user with comparisons off', () => {
    expect(cohortEligible({ ...candidate, compareStrength: false }, options)).toBe(false);
  });

  it('leaves out a user without the current consent', () => {
    expect(cohortEligible({ ...candidate, consentVersion: '2026-12-v14' }, options)).toBe(false);
    expect(cohortEligible({ ...candidate, consentVersion: null }, options)).toBe(false);
  });

  it('leaves out a user with one session of the lift', () => {
    expect(cohortEligible({ ...candidate, sessions: 1 }, options)).toBe(false);
  });

  it('counts synthetic users only when told to include them', () => {
    expect(cohortEligible({ ...candidate, synthetic: true }, options)).toBe(false);
    expect(
      cohortEligible({ ...candidate, synthetic: true }, { ...options, includeSynthetic: true }),
    ).toBe(true);
  });

  it('puts sex other in the chosen group, and nowhere without one (D5)', () => {
    expect(cohortGroup('male', null)).toBe('male');
    expect(cohortGroup('female', 'male')).toBe('female');
    expect(cohortGroup('other', 'female')).toBe('female');
    expect(cohortGroup('other', null)).toBeNull();
    expect(cohortEligible({ ...candidate, sex: 'other' }, options)).toBe(false);
    expect(cohortEligible({ ...candidate, sex: 'other', strengthGroup: 'female' }, options)).toBe(
      true,
    );
  });

  /** One user per ratio: one set of 1 rep at 100 kg of body weight. */
  const users = (ratios: readonly number[]) =>
    ratios.map((ratio) => ({
      sessions: [{ localDate: '2026-12-01', sets: [set(Math.round(ratio * 100), 1)] }],
      weights: [],
      profileWeightKg: 100,
    }));

  it('leaves out a ratio above 1.5 × the reference highest point', () => {
    // The reference tops at 1.48: the bound is 2.22.
    expect(cohortTable(users([...spread(60), 2.3]), 1.48, today).n).toBe(60);
    expect(cohortTable(users([...spread(60), 2.22]), 1.48, today).n).toBe(61);
  });

  it('counts a user with a typo with their best plausible set (M1)', () => {
    const typo = {
      sessions: [
        { localDate: '2026-12-01', sets: [set(250, 1)] },
        { localDate: '2026-12-08', sets: [set(120, 1)] },
      ],
      weights: [],
      profileWeightKg: 100,
    };
    const table = cohortTable([...users(spread(60)), typo], 1.48, today);
    expect(table.n).toBe(61);
    expect(table.quantiles!['95']).toBeLessThan(2.22);
  });

  it('without a reference, leaves out a ratio above 1.5 × the 95th percentile of every best', () => {
    expect(cohortTable(users([...spread(99), 5]), null, today).n).toBe(99);
  });

  it('returns no table below 50 users (AC14)', () => {
    expect(cohortTable(users(spread(49)), 1.48, today)).toEqual({ n: 49, quantiles: null });
  });
});

describe('cohortQuantiles (AC14, D9)', () => {
  it('publishes every 5th percentile from the 5th to the 95th below 1,000 users', () => {
    const q = cohortQuantiles(spread(999, 0.5, 0.001))!;
    expect(
      Object.keys(q)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95]);
  });

  it('adds the 1st and the 99th from 1,000 users', () => {
    const q = cohortQuantiles(spread(1000, 0.5, 0.001))!;
    expect(Object.keys(q)).toHaveLength(21);
    expect(q['1']).toBeGreaterThan(0.5);
    expect(q['99']).toBeLessThan(1.5);
  });

  it('interpolates between the sorted ratios, to 0.01', () => {
    // 0.51 … 1.51: the median is 1.01; the 25th is 0.76.
    const q = cohortQuantiles(spread(101))!;
    expect(q['50']).toBe(1.01);
    expect(q['25']).toBe(0.76);
    expect(Object.values(q).every((v) => Number(v.toFixed(2)) === v)).toBe(true);
  });

  it('is null below 50 users', () => {
    expect(cohortQuantiles(spread(49))).toBeNull();
  });
});

describe('shouldRepublish (D9)', () => {
  const table = (n: number) => ({ n, quantiles: n >= 50 ? { '5': 0.5, '95': 1.5 } : null });

  it('publishes a first table, one that crosses 50 users, and a change of 10 users or more', () => {
    expect(shouldRepublish(null, table(60))).toBe(true);
    expect(shouldRepublish(table(45), table(50))).toBe(true);
    expect(shouldRepublish(table(60), table(70))).toBe(true);
    expect(shouldRepublish(table(70), table(60))).toBe(true);
  });

  it('keeps the stored table for a change of fewer than 10 users', () => {
    expect(shouldRepublish(table(60), table(61))).toBe(false);
    expect(shouldRepublish(table(60), table(69))).toBe(false);
    expect(shouldRepublish(table(30), table(31))).toBe(false);
  });
});

describe('plausibleMaxRatio and isPlausible (Safety)', () => {
  it('is 1.5 × the reference highest point, else 1.5 × the app 95th percentile', () => {
    expect(plausibleMaxRatio(BENCH_MEN, null)).toBeCloseTo(2.22);
    expect(plausibleMaxRatio(null, { '5': 0.6, '95': 1.4 })).toBeCloseTo(2.1);
    expect(plausibleMaxRatio(null, null)).toBeNull();
  });

  it('takes a ratio on the bound as plausible, whatever the float error', () => {
    expect(isPlausible(2.22, plausibleMaxRatio(BENCH_MEN, null))).toBe(true);
    expect(isPlausible(2.23, plausibleMaxRatio(BENCH_MEN, null))).toBe(false);
    expect(isPlausible(9, null)).toBe(true);
  });
});

describe('standingStatus (AC5, AC13, D5, D10)', () => {
  const base = {
    sex: 'male' as const,
    birthDate: '1995-03-01',
    safetyFlags: [],
    comparison: { enabled: true, group: null },
    today: '2026-12-14',
  };

  it('is on by default', () => {
    expect(standingStatus(base)).toBe('on');
  });

  it('puts the safety statuses first', () => {
    expect(standingStatus({ ...base, birthDate: '2010-01-01' })).toBe('teen');
    expect(standingStatus({ ...base, safetyFlags: ['ed_soft_stop'] })).toBe('ed_soft_stop');
    expect(standingStatus({ ...base, safetyFlags: ['low_bmi'] })).toBe('low_bmi');
    expect(standingStatus({ ...base, safetyFlags: ['low_target_bmi'] })).toBe('low_bmi');
    expect(standingStatus({ ...base, safetyFlags: ['pregnancy'] })).toBe('pregnancy');
    expect(
      standingStatus({
        ...base,
        safetyFlags: ['ed_soft_stop'],
        comparison: { enabled: false, group: null },
      }),
    ).toBe('ed_soft_stop');
  });

  it('is off with the setting off, and asks sex other for a group', () => {
    expect(standingStatus({ ...base, comparison: { enabled: false, group: null } })).toBe('off');
    expect(standingStatus({ ...base, sex: 'other' })).toBe('choose_group');
    expect(
      standingStatus({ ...base, sex: 'other', comparison: { enabled: true, group: 'female' } }),
    ).toBe('on');
  });
});

describe('effectiveStatus (M3)', () => {
  const standing = {
    status: 'on' as const,
    comparison: { enabled: true, group: null },
    group: 'male' as const,
    overall: null,
    lifts: [],
    computedAt: '2026-12-14T08:00:00.000Z',
  };
  const profile = {
    sex: 'male' as const,
    birthDate: '1995-03-01',
    safetyFlags: [],
    heightCm: 180,
  };
  const today = '2026-12-14';

  it('keeps on when the cached profile and the body weight allow it', () => {
    expect(effectiveStatus({ standing, profile, bodyWeightKg: 80, today })).toBe('on');
  });

  it('reads the cached flags again: a flag raised after the standing turns it off', () => {
    expect(
      effectiveStatus({
        standing,
        profile: { ...profile, safetyFlags: ['ed_soft_stop'] },
        bodyWeightKg: 80,
        today,
      }),
    ).toBe('ed_soft_stop');
  });

  it('counts a body weight under the low-BMI threshold as low_bmi before the server says so', () => {
    // 64 kg at 1.80 m: BMI 19.8, under 20.
    expect(effectiveStatus({ standing, profile, bodyWeightKg: 64, today })).toBe('low_bmi');
    expect(effectiveStatus({ standing, profile, bodyWeightKg: 65, today })).toBe('on');
  });

  it('keeps a status the server already gave', () => {
    expect(
      effectiveStatus({
        standing: { ...standing, status: 'off' },
        profile,
        bodyWeightKg: 80,
        today,
      }),
    ).toBe('off');
  });
});

describe('buildStrengthStanding (AC9, AC10, AC12, AC14)', () => {
  const BENCH = '00000000-0000-4000-8000-000000000001';
  const OHP = '00000000-0000-4000-8000-000000000002';
  const CURL = '00000000-0000-4000-8000-000000000003';
  const OWN = '00000000-0000-4000-8000-000000000004';
  const SQUAT = '00000000-0000-4000-8000-000000000005';
  const reference = (
    exerciseId: string,
    quantiles: Quantiles,
    extra: Partial<StrengthReference> = {},
  ): StrengthReference => ({
    exerciseId,
    sex: 'male',
    ageBand: '18-29',
    quantiles,
    anchorExerciseId: null,
    ratio: null,
    approximate: false,
    ...extra,
  });
  const cohort = (exerciseId: string, n: number, quantiles: Quantiles | null): StrengthCohort => ({
    exerciseId,
    sex: 'male',
    n,
    quantiles,
    includesSynthetic: false,
    computedAt: '2026-12-14T08:00:00.000Z',
  });
  const one = (weightKg: number) => [{ localDate: '2026-12-10', sets: [set(weightKg, 1)] }];

  const input: StandingInput = {
    today: '2026-12-14',
    computedAt: '2026-12-14T10:00:00.000Z',
    profile: { sex: 'male', birthDate: '2000-03-01', safetyFlags: [], weightKg: 80 },
    comparison: { enabled: true, group: null },
    weights: [],
    lifts: [
      {
        exerciseId: CURL,
        name: 'Curl de bíceps con barra',
        custom: false,
        tracking: 'weight_reps' as const,
        sessions: one(40),
      },
      {
        exerciseId: BENCH,
        name: 'Press de banca',
        custom: false,
        tracking: 'weight_reps' as const,
        sessions: one(100),
      },
      {
        exerciseId: OHP,
        name: 'Press militar',
        custom: false,
        tracking: 'weight_reps' as const,
        sessions: one(60),
      },
      {
        exerciseId: OWN,
        name: 'Mi press',
        custom: true,
        tracking: 'weight_reps' as const,
        sessions: one(50),
      },
      {
        exerciseId: SQUAT,
        name: 'Sentadilla',
        custom: false,
        tracking: 'weight_reps' as const,
        sessions: one(300),
      },
    ],
    references: [
      reference(BENCH, BENCH_MEN),
      reference(OHP, derivedQuantiles(BENCH_MEN, 0.62), {
        anchorExerciseId: BENCH,
        ratio: 0.62,
        approximate: true,
      }),
      reference(SQUAT, { '10': 1, '90': 2 }),
      // Another group and another band are never read.
      reference(CURL, { '10': 0.1, '90': 0.2 }, { sex: 'female' }),
      reference(CURL, { '10': 0.1, '90': 0.2 }, { ageBand: '30-39' }),
    ],
    cohorts: [cohort(BENCH, 320, { '5': 0.8, '50': 1.25, '95': 1.7 }), cohort(CURL, 12, null)],
    names: { [BENCH]: 'Press de banca' },
  };

  it('gives each lift its ratio, percentile, league and table, best first', () => {
    const standing = buildStrengthStanding(input);
    expect(standing.status).toBe('on');
    expect(standing.group).toBe('male');
    expect(standing.computedAt).toBe(input.computedAt);
    const byId = new Map(standing.lifts.map((l) => [l.exerciseId, l]));
    const bench = byId.get(BENCH);
    const ohp = byId.get(OHP);
    expect(bench).toMatchObject({
      exerciseId: BENCH,
      bestE1rmKg: 100,
      bodyWeightKg: 80,
      ratio: 1.25,
      approximate: false,
      anchor: null,
      cohort: { n: 320 },
      reason: null,
    });
    expect(bench!.cohort.appWeight).toBeCloseTo(320 / 820);
    expect(bench!.percentile).toEqual(
      blendedPercentile(1.25, BENCH_MEN, { n: 320, quantiles: input.cohorts[0]!.quantiles })
        .percentile,
    );
    expect(bench!.league).toBe(leagueOf(bench!.percentile!.value));
    expect(bench!.table).toEqual(
      percentileTable(BENCH_MEN, { n: 320, quantiles: input.cohorts[0]!.quantiles }),
    );
    // A derived lift: approximate, with its anchor.
    expect(ohp).toMatchObject({
      exerciseId: OHP,
      approximate: true,
      anchor: { exerciseId: BENCH, name: 'Press de banca' },
      cohort: { n: 0, appWeight: 0 },
    });
    expect(ohp!.percentile).toEqual(referencePercentile(0.75, derivedQuantiles(BENCH_MEN, 0.62)));
  });

  it('says why a lift has no percentile (AC9, AC12, Safety)', () => {
    const lifts = buildStrengthStanding(input).lifts;
    const byId = new Map(lifts.map((l) => [l.exerciseId, l]));
    expect(byId.get(CURL)).toMatchObject({
      percentile: null,
      league: null,
      table: null,
      reason: 'not_enough_data',
      // A cohort below 50 users is reported as 0 (D9).
      cohort: { n: 0, appWeight: 0 },
    });
    expect(byId.get(OWN)).toMatchObject({ percentile: null, reason: 'no_reference', table: null });
    // 300 kg at 80 kg: 3.75 × body weight, above 1.5 × 2 = 3.
    expect(byId.get(SQUAT)).toMatchObject({
      percentile: null,
      league: null,
      reason: 'implausible',
      maxRatio: 3,
    });
    // Lifts with a percentile first (press militar 69, press banca 64), the rest by name.
    expect(lifts.map((l) => l.exerciseId)).toEqual([OHP, BENCH, CURL, OWN, SQUAT]);
  });

  it('computes "Tu liga" from the lifts with a percentile', () => {
    const standing = buildStrengthStanding(input);
    const ranked = standing.lifts.filter((l) => l.percentile !== null);
    expect(standing.overall).toEqual(
      overallLeague(
        ranked.map((l) => ({ exerciseId: l.exerciseId, percentile: l.percentile!.value })),
      ),
    );
  });

  it('returns no lift and no league unless the status is on (AC5, AC13)', () => {
    for (const change of [
      { profile: { ...input.profile, safetyFlags: ['ed_soft_stop' as const] } },
      { profile: { ...input.profile, safetyFlags: ['low_target_bmi' as const] } },
      { profile: { ...input.profile, birthDate: '2010-01-01' } },
      { comparison: { enabled: false, group: null } },
      { profile: { ...input.profile, sex: 'other' as const } },
    ]) {
      const standing = buildStrengthStanding({ ...input, ...change });
      expect(standing.status).not.toBe('on');
      expect(standing.lifts).toEqual([]);
      expect(standing.overall).toBeNull();
      expect(standing.group).toBeNull();
    }
  });

  it('compares sex other with the chosen group (D5)', () => {
    const standing = buildStrengthStanding({
      ...input,
      profile: { ...input.profile, sex: 'other' },
      comparison: { enabled: true, group: 'male' },
    });
    expect(standing.status).toBe('on');
    expect(standing.group).toBe('male');
    expect(standing.lifts.map((l) => l.percentile)).toEqual(
      buildStrengthStanding(input).lifts.map((l) => l.percentile),
    );
  });

  it('ranks a lift with its best plausible set and flags the typo (M1)', () => {
    const standing = buildStrengthStanding({
      ...input,
      lifts: [
        {
          exerciseId: SQUAT,
          name: 'Sentadilla',
          custom: false,
          tracking: 'weight_reps',
          sessions: [
            { localDate: '2026-12-01', sets: [set(120, 1)] },
            { localDate: '2026-12-10', sets: [set(300, 1)] },
          ],
        },
      ],
    });
    // 300 kg (3.75) is above the bound of 3; 120 kg (1.5) ranks.
    expect(standing.lifts[0]).toMatchObject({
      bestE1rmKg: 120,
      ratio: 1.5,
      implausibleSet: true,
      reason: null,
      percentile: referencePercentile(1.5, { '10': 1, '90': 2 }),
    });
    expect(standing.overall?.exerciseIds).toEqual([SQUAT]);
  });

  it('flags an implausible-only lift without counting it in "Tu liga" (M1)', () => {
    const squat = buildStrengthStanding(input).lifts.find((l) => l.exerciseId === SQUAT);
    expect(squat).toMatchObject({ implausibleSet: true, percentile: null });
    expect(buildStrengthStanding(input).overall?.exerciseIds).not.toContain(SQUAT);
  });

  it('skips exercises that are not weight ones', () => {
    const standing = buildStrengthStanding({
      ...input,
      lifts: [
        {
          exerciseId: BENCH,
          name: 'Press de banca',
          custom: false,
          tracking: 'reps',
          sessions: one(100),
        },
      ],
    });
    expect(standing.lifts).toEqual([]);
  });

  it('never reads a cohort below 50 users, even if one were given (AC14)', () => {
    const standing = buildStrengthStanding({
      ...input,
      cohorts: [cohort(CURL, 40, { '5': 0.3, '95': 0.6 })],
    });
    expect(standing.lifts.find((l) => l.exerciseId === CURL)).toMatchObject({
      percentile: null,
      reason: 'not_enough_data',
    });
  });

  it('leaves out lifts without a set of 1–10 reps in the window', () => {
    const standing = buildStrengthStanding({
      ...input,
      lifts: [
        {
          exerciseId: BENCH,
          name: 'Press de banca',
          custom: false,
          tracking: 'weight_reps' as const,
          sessions: [{ localDate: '2025-01-01', sets: [set(100, 1)] }],
        },
      ],
    });
    expect(standing.lifts).toEqual([]);
    expect(standing.overall).toBeNull();
  });
});
