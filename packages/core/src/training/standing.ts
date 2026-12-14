import {
  CONSENT_VERSION,
  LEAGUE_FLOORS,
  LEAGUES,
  STRENGTH_LIMITS,
  type AgeBand,
  type ExerciseSession,
  type League,
  type Percentile,
  type PercentileTable,
  type Quantiles,
  type SafetyFlag,
  type Sex,
  type StrengthCohort,
  type StrengthComparison,
  type StrengthGroup,
  type StrengthLiftStanding,
  type StrengthReference,
  type StrengthStandingResponse,
  type StrengthStatus,
} from '@pt/contracts';
import { computeAge, daysBetween } from '../dates';
import { roundTo } from '../units';
import type { WeightPoint } from '../weight/trend';
import { estimatedOneRepMax } from './bests';

/**
 * Strength standing (spec 024): the ratio of the best estimated 1RM to the body weight, its percentile
 * against published references and the app's users, and the leagues. Pure: the API and the mock
 * backend build the same standing, and the device computes a new record's percentile offline from the
 * table the standing carries.
 */

type RatioSession = Pick<ExerciseSession, 'localDate' | 'sets'>;

export interface StrengthRatio {
  bestE1rmKg: number;
  bestDate: string;
  bestSet: { weightKg: number; reps: number };
  bodyWeightKg: number;
  ratio: number;
}

/** Comparisons of floats from JSON (1.5 × 1.48 is 2.2199999…): a ratio this close to a bound is on it. */
const EPSILON = 1e-9;

/** The best estimated 1RM of the window from sets of 1–10 reps; the first time on a tie (AC6). */
function bestRankingSet(
  sessions: readonly RatioSession[],
  today: string,
): { e1rm: number; localDate: string; weightKg: number; reps: number } | null {
  let best: { e1rm: number; localDate: string; weightKg: number; reps: number } | null = null;
  const ordered = [...sessions].sort((a, b) => a.localDate.localeCompare(b.localDate));
  for (const session of ordered) {
    const age = daysBetween(session.localDate, today);
    if (age < 0 || age >= STRENGTH_LIMITS.windowDays) continue;
    const sets = [...session.sets].sort((a, b) => a.setNumber - b.setNumber);
    for (const set of sets) {
      const { weightKg, reps } = set;
      if (weightKg === null || reps === null) continue;
      if (reps < STRENGTH_LIMITS.rankingRepsMin || reps > STRENGTH_LIMITS.rankingRepsMax) continue;
      const e1rm = estimatedOneRepMax(weightKg, reps);
      if (e1rm === null) continue;
      if (best === null || e1rm > best.e1rm) {
        best = { e1rm, localDate: session.localDate, weightKg, reps };
      }
    }
  }
  return best;
}

/** The weight log entry closest to `date` within ±30 days (the earlier on a tie), else null. */
export function bodyWeightOn(weights: readonly WeightPoint[], date: string): number | null {
  let best: { distance: number; localDate: string; weightKg: number } | null = null;
  for (const w of weights) {
    const distance = Math.abs(daysBetween(w.localDate, date));
    if (distance > STRENGTH_LIMITS.bodyWeightWindowDays) continue;
    if (
      best === null ||
      distance < best.distance ||
      (distance === best.distance && w.localDate < best.localDate)
    ) {
      best = { distance, localDate: w.localDate, weightKg: w.weightKg };
    }
  }
  return best?.weightKg ?? null;
}

/**
 * AC6: the best estimated 1RM of the last 365 days from sets of 1–10 reps, its date and set, the body
 * weight used (the closest weight log entry within ±30 days of that date, else the profile weight)
 * and the ratio rounded to 0.01. Null without such a set.
 */
export function strengthRatio(input: {
  sessions: readonly RatioSession[];
  weights: readonly WeightPoint[];
  profileWeightKg: number;
  today: string;
}): StrengthRatio | null {
  const best = bestRankingSet(input.sessions, input.today);
  if (best === null) return null;
  const bodyWeightKg = bodyWeightOn(input.weights, best.localDate) ?? input.profileWeightKg;
  return {
    bestE1rmKg: best.e1rm,
    bestDate: best.localDate,
    bestSet: { weightKg: best.weightKg, reps: best.reps },
    bodyWeightKg,
    ratio: roundTo(best.e1rm / bodyWeightKg, 2),
  };
}

/** The age band of the norms; 18–19 take 20–29's. */
export function ageBand(birthDate: string, today: string): AgeBand {
  const age = computeAge(birthDate, today);
  if (age < 30) return '18-29';
  if (age < 40) return '30-39';
  if (age < 50) return '40-49';
  if (age < 60) return '50-59';
  return '60+';
}

// ── Percentiles ───────────────────────────────────────────────────────────────────────────────────

interface Point {
  ratio: number;
  percentile: number;
}

/** A raw percentile, before rounding. */
interface RawPercentile {
  value: number;
  bound: Percentile['bound'];
}

/** The quantiles as points, by percentile (so by ratio too: the ratio never falls). */
function pointsOf(quantiles: Quantiles): Point[] {
  return Object.entries(quantiles)
    .map(([key, ratio]) => ({ ratio, percentile: Number(key) }))
    .sort((a, b) => a.percentile - b.percentile);
}

/**
 * The percentile of a ratio on points sorted by ratio then percentile, interpolated on a log scale.
 * `upper` takes the highest point of a flat stretch (the value at the ratio itself); `lower` the
 * lowest (the limit from below, used to build a table that keeps the jump).
 */
function evaluate(points: readonly Point[], ratio: number, side: 'upper' | 'lower'): RawPercentile {
  const first = points[0]!;
  const last = points.at(-1)!;
  if (ratio < first.ratio - EPSILON) return { value: first.percentile, bound: 'below' };
  if (ratio > last.ratio + EPSILON) return { value: last.percentile, bound: 'above' };
  const equal = points.filter((p) => Math.abs(p.ratio - ratio) <= EPSILON);
  if (equal.length > 0) {
    const values = equal.map((p) => p.percentile);
    return { value: side === 'upper' ? Math.max(...values) : Math.min(...values), bound: 'exact' };
  }
  let i = 0;
  while (points[i + 1]!.ratio < ratio) i++;
  const a = points[i]!;
  const b = points[i + 1]!;
  const t = Math.log(ratio / a.ratio) / Math.log(b.ratio / a.ratio);
  return { value: a.percentile + t * (b.percentile - a.percentile), bound: 'exact' };
}

const rounded = (raw: RawPercentile): Percentile => ({
  value: Math.min(100, Math.max(0, Math.round(raw.value))),
  bound: raw.bound,
});

/**
 * AC7: the percentile of a ratio against a reference table, interpolated on a log scale between its
 * points (any points); `below` / `above` its extreme points outside them.
 */
export function referencePercentile(ratio: number, quantiles: Quantiles): Percentile {
  return rounded(evaluate(pointsOf(quantiles), ratio, 'upper'));
}

/** AC7: the same against the app's quantiles. */
export function appPercentile(ratio: number, quantiles: Quantiles): Percentile {
  return referencePercentile(ratio, quantiles);
}

/** The app's weight in the blend: 0 below 50 users, then n / (n + 500) (Assumptions). */
export function blendWeight(n: number): number {
  if (n < STRENGTH_LIMITS.cohortMin) return 0;
  return n / (n + STRENGTH_LIMITS.blendConstant);
}

export interface CohortTable {
  n: number;
  quantiles: Quantiles | null;
}

/** The app's quantiles when usable: never below 50 users (AC14). */
const usable = (cohort: CohortTable): Quantiles | null =>
  cohort.n >= STRENGTH_LIMITS.cohortMin ? cohort.quantiles : null;

function blend(app: RawPercentile, reference: RawPercentile, w: number): RawPercentile {
  const bound = app.bound === reference.bound ? app.bound : 'exact';
  return { value: w * app.value + (1 - w) * reference.value, bound };
}

/**
 * AC7: `P = w × P_app + (1 − w) × P_ref`, rounded to a whole percent: the reference alone below 50
 * users, the app alone without a reference from 50 users, none without both. `below` / `above` only
 * when both parts are; `appWeight` is the weight the app took.
 */
export function blendedPercentile(
  ratio: number,
  reference: Quantiles | null,
  cohort: CohortTable,
): { percentile: Percentile | null; appWeight: number } {
  const app = usable(cohort);
  if (reference === null) {
    if (app === null) return { percentile: null, appWeight: 0 };
    return { percentile: appPercentile(ratio, app), appWeight: 1 };
  }
  if (app === null) return { percentile: referencePercentile(ratio, reference), appWeight: 0 };
  const w = blendWeight(cohort.n);
  const raw = blend(
    evaluate(pointsOf(app), ratio, 'upper'),
    evaluate(pointsOf(reference), ratio, 'upper'),
    w,
  );
  return { percentile: rounded(raw), appWeight: w };
}

/**
 * The blended lookup table (ratio → percentile) the standing carries for the device (AC15): the blend
 * evaluated at every point of both tables. Both parts are linear on a log scale between those points,
 * so `tablePercentile` gives the same percentile as `blendedPercentile` at any ratio. A jump (a flat
 * stretch of quantiles) keeps two points at the same ratio.
 */
export function percentileTable(
  reference: Quantiles | null,
  cohort: CohortTable,
): PercentileTable | null {
  const app = usable(cohort);
  if (reference === null && app === null) return null;
  if (reference === null || app === null) return pointsOf((reference ?? app)!);
  const w = blendWeight(cohort.n);
  const refPoints = pointsOf(reference);
  const appPoints = pointsOf(app);
  const ratios = [...new Set([...refPoints, ...appPoints].map((p) => p.ratio))].sort(
    (a, b) => a - b,
  );
  const table: Point[] = [];
  for (const ratio of ratios) {
    const lower = blend(
      evaluate(appPoints, ratio, 'lower'),
      evaluate(refPoints, ratio, 'lower'),
      w,
    ).value;
    const upper = blend(
      evaluate(appPoints, ratio, 'upper'),
      evaluate(refPoints, ratio, 'upper'),
      w,
    ).value;
    table.push({ ratio, percentile: lower });
    if (upper !== lower) table.push({ ratio, percentile: upper });
  }
  return table;
}

/** A ratio's percentile from a blended table, on the device (AC3, AC15). */
export function tablePercentile(ratio: number, table: PercentileTable): Percentile {
  return rounded(evaluate(table, ratio, 'upper'));
}

/** A derived lift's reference: its anchor's table times its ratio (AC7), to 0.001. */
export function derivedQuantiles(anchor: Quantiles, ratio: number): Quantiles {
  return Object.fromEntries(
    Object.entries(anchor).map(([key, value]) => [key, roundTo(value * ratio, 3)]),
  );
}

/**
 * The plausibility bound (AC8, Safety): 1.5 × the reference's highest point, or, without a reference,
 * 1.5 × the app's 95th percentile; null without both.
 */
export function plausibleMaxRatio(
  reference: Quantiles | null,
  app: Quantiles | null,
): number | null {
  if (reference !== null) {
    return STRENGTH_LIMITS.plausibilityFactor * Math.max(...Object.values(reference));
  }
  const p95 = app?.[String(STRENGTH_LIMITS.cutHighPercentile)];
  return p95 === undefined ? null : STRENGTH_LIMITS.plausibilityFactor * p95;
}

// ── Leagues ───────────────────────────────────────────────────────────────────────────────────────

/** AC11: Bronce < 20, Plata 20–39, Oro 40–59, Platino 60–79, Diamante 80–94, Élite ≥ 95. */
export function leagueOf(percentile: number): League {
  let league: League = 'bronze';
  for (const candidate of LEAGUES) {
    if (percentile >= LEAGUE_FLOORS[candidate]) league = candidate;
  }
  return league;
}

/** The order of a league, to compare two (a rise, AC3). */
export const leagueRank = (league: League): number => LEAGUES.indexOf(league);

/**
 * AC11: "Tu liga", the league of the mean percentile of the best three lifts (one or two when that is
 * all there is), rounded to a whole percent; null without a lift with a percentile.
 */
export function overallLeague(
  lifts: readonly { exerciseId: string; percentile: number }[],
): { league: League; percentile: number; exerciseIds: string[] } | null {
  const best = [...lifts]
    .sort((a, b) => b.percentile - a.percentile)
    .slice(0, STRENGTH_LIMITS.overallLifts);
  if (best.length === 0) return null;
  const percentile = Math.round(best.reduce((sum, l) => sum + l.percentile, 0) / best.length);
  return { league: leagueOf(percentile), percentile, exerciseIds: best.map((l) => l.exerciseId) };
}

// ── The cohort ────────────────────────────────────────────────────────────────────────────────────

/** The group a user is compared in: their sex, or the group chosen with sex `other` (D5). */
export function cohortGroup(sex: Sex, strengthGroup: StrengthGroup | null): StrengthGroup | null {
  return sex === 'other' ? strengthGroup : sex;
}

export interface CohortCandidate {
  birthDate: string;
  sex: Sex;
  strengthGroup: StrengthGroup | null;
  /** The flags stored on the profile. */
  safetyFlags: readonly SafetyFlag[];
  compareStrength: boolean;
  /** The version of the user's health-data consent; null without one. */
  consentVersion: string | null;
  synthetic: boolean;
  /** Sessions of the lift in the window. */
  sessions: number;
}

/** The flags that keep a user out of every comparison (AC5, AC8). */
const EXCLUDING_FLAGS: readonly SafetyFlag[] = [
  'teen_limited',
  'ed_soft_stop',
  'low_bmi',
  'low_target_bmi',
];

/**
 * AC8: whether a user counts in a lift's cohort: 18 or older, no `teen_limited`, `ed_soft_stop`,
 * `low_bmi` or `low_target_bmi`, comparisons on, the current consent, a group, at least 2 sessions
 * of the lift; a synthetic user only with `includeSynthetic`. The plausibility bound is `cohortTable`'s.
 */
export function cohortEligible(
  candidate: CohortCandidate,
  options: { today: string; includeSynthetic: boolean },
): boolean {
  if (candidate.synthetic && !options.includeSynthetic) return false;
  if (computeAge(candidate.birthDate, options.today) < STRENGTH_LIMITS.minAge) return false;
  if (candidate.safetyFlags.some((flag) => EXCLUDING_FLAGS.includes(flag))) return false;
  if (!candidate.compareStrength) return false;
  if (candidate.consentVersion !== CONSENT_VERSION) return false;
  if (cohortGroup(candidate.sex, candidate.strengthGroup) === null) return false;
  return candidate.sessions >= STRENGTH_LIMITS.minSessions;
}

/** The value at percentile `p` of sorted values, interpolated between neighbours (type 7). */
function quantile(sorted: readonly number[], p: number): number {
  const index = (p / 100) * (sorted.length - 1);
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low]! + (index - low) * (sorted[high]! - sorted[low]!);
}

/**
 * AC14: the quantiles of the eligible users' ratios, to 0.001: none below 50 users, the 5th to the 95th
 * percentiles below 200 (the extremes would be one person's value), the 1st to the 99th from 200.
 */
export function cohortQuantiles(ratios: readonly number[]): Quantiles | null {
  if (ratios.length < STRENGTH_LIMITS.cohortMin) return null;
  const sorted = [...ratios].sort((a, b) => a - b);
  const full = ratios.length >= STRENGTH_LIMITS.fullTableFrom;
  const from = full ? 1 : STRENGTH_LIMITS.cutLowPercentile;
  const to = full ? 99 : STRENGTH_LIMITS.cutHighPercentile;
  const quantiles: Quantiles = {};
  for (let p = from; p <= to; p++) quantiles[String(p)] = roundTo(quantile(sorted, p), 3);
  return quantiles;
}

/**
 * AC8, AC14: a lift's cohort from its eligible users' ratios. A ratio above the plausibility bound
 * (1.5 × the reference's highest point, else 1.5 × the 95th percentile of all the ratios) is a typo or
 * a test entry and is left out.
 */
export function cohortTable(
  ratios: readonly number[],
  referenceMaxRatio: number | null,
): CohortTable {
  let bound: number | null = null;
  if (referenceMaxRatio !== null) {
    bound = STRENGTH_LIMITS.plausibilityFactor * referenceMaxRatio;
  } else if (ratios.length >= STRENGTH_LIMITS.cohortMin) {
    const sorted = [...ratios].sort((a, b) => a - b);
    bound =
      STRENGTH_LIMITS.plausibilityFactor * quantile(sorted, STRENGTH_LIMITS.cutHighPercentile);
  }
  const kept = bound === null ? [...ratios] : ratios.filter((r) => r <= bound + EPSILON);
  return { n: kept.length, quantiles: cohortQuantiles(kept) };
}

// ── The standing ──────────────────────────────────────────────────────────────────────────────────

/**
 * AC5, AC13, D5: whether comparisons show. The safety statuses come first: under 18 (from the birth
 * date, so a stored `teen_limited` cannot go stale), `ed_soft_stop`, then `low_bmi` or
 * `low_target_bmi`; then the setting; then sex `other` without a group.
 */
export function standingStatus(input: {
  sex: Sex;
  birthDate: string;
  safetyFlags: readonly SafetyFlag[];
  comparison: StrengthComparison;
  today: string;
}): StrengthStatus {
  if (computeAge(input.birthDate, input.today) < STRENGTH_LIMITS.minAge) return 'teen';
  if (input.safetyFlags.includes('ed_soft_stop')) return 'ed_soft_stop';
  if (input.safetyFlags.includes('low_bmi') || input.safetyFlags.includes('low_target_bmi')) {
    return 'low_bmi';
  }
  if (!input.comparison.enabled) return 'off';
  if (cohortGroup(input.sex, input.comparison.group) === null) return 'choose_group';
  return 'on';
}

export interface StandingLiftInput {
  exerciseId: string;
  /** In the requested locale. */
  name: string;
  /** An exercise of the user's own: never compared. */
  custom: boolean;
  sessions: readonly RatioSession[];
}

export interface StandingInput {
  today: string;
  computedAt: string;
  profile: {
    sex: Sex;
    birthDate: string;
    safetyFlags: readonly SafetyFlag[];
    weightKg: number;
  };
  comparison: StrengthComparison;
  weights: readonly WeightPoint[];
  /** The user's weight exercises. */
  lifts: readonly StandingLiftInput[];
  references: readonly StrengthReference[];
  cohorts: readonly Pick<StrengthCohort, 'exerciseId' | 'sex' | 'n' | 'quantiles'>[];
  /** Names of the anchors, in the requested locale. */
  names: Readonly<Record<string, string>>;
}

/**
 * `GET /me/strength/standing` (AC9, AC10, AC12, AC14): every weight lift with a ranking set, its
 * ratio, percentile, league and blended table, or the reason it has none; "Tu liga". Only the user's own
 * values and aggregate tables. Lifts with a percentile first (highest first), the rest by name.
 */
export function buildStrengthStanding(input: StandingInput): StrengthStandingResponse {
  const status = standingStatus({
    ...input.profile,
    comparison: input.comparison,
    today: input.today,
  });
  const group = cohortGroup(input.profile.sex, input.comparison.group);
  if (status !== 'on' || group === null) {
    return {
      status,
      comparison: input.comparison,
      group: null,
      overall: null,
      lifts: [],
      computedAt: input.computedAt,
    };
  }
  const band = ageBand(input.profile.birthDate, input.today);
  const lifts: StrengthLiftStanding[] = [];
  for (const lift of input.lifts) {
    const ratio = strengthRatio({
      sessions: lift.sessions,
      weights: input.weights,
      profileWeightKg: input.profile.weightKg,
      today: input.today,
    });
    if (ratio === null) continue;
    const reference = lift.custom
      ? undefined
      : input.references.find(
          (r) => r.exerciseId === lift.exerciseId && r.sex === group && r.ageBand === band,
        );
    const found = lift.custom
      ? undefined
      : input.cohorts.find((c) => c.exerciseId === lift.exerciseId && c.sex === group);
    const cohort: CohortTable = { n: found?.n ?? 0, quantiles: found?.quantiles ?? null };
    const refQuantiles = reference?.quantiles ?? null;
    const maxRatio = plausibleMaxRatio(refQuantiles, usable(cohort));
    const implausible = maxRatio !== null && ratio.ratio > maxRatio + EPSILON;
    const { percentile, appWeight } = blendedPercentile(ratio.ratio, refQuantiles, cohort);
    const shown = implausible ? null : percentile;
    const anchorId = reference?.anchorExerciseId ?? null;
    lifts.push({
      exerciseId: lift.exerciseId,
      name: lift.name,
      ...ratio,
      percentile: shown,
      approximate: reference?.approximate ?? false,
      anchor:
        anchorId === null ? null : { exerciseId: anchorId, name: input.names[anchorId] ?? '' },
      league: shown === null ? null : leagueOf(shown.value),
      maxRatio,
      cohort: { n: cohort.n, appWeight },
      table: percentileTable(refQuantiles, cohort),
      reason: lift.custom
        ? 'no_reference'
        : implausible
          ? 'implausible'
          : percentile === null
            ? 'not_enough_data'
            : null,
    });
  }
  const sorted = sortLifts(lifts);
  return {
    status,
    comparison: input.comparison,
    group,
    overall: overallOf(sorted),
    lifts: sorted,
    computedAt: input.computedAt,
  };
}

/** Lifts with a percentile first, highest first; the rest by name. */
export function sortLifts(lifts: readonly StrengthLiftStanding[]): StrengthLiftStanding[] {
  return [...lifts].sort((a, b) => {
    if (a.percentile && b.percentile) {
      return b.percentile.value - a.percentile.value || a.name.localeCompare(b.name);
    }
    if (a.percentile) return -1;
    if (b.percentile) return 1;
    return a.name.localeCompare(b.name);
  });
}

/** "Tu liga" from the lifts of a standing. */
export function overallOf(
  lifts: readonly StrengthLiftStanding[],
): StrengthStandingResponse['overall'] {
  return overallLeague(
    lifts
      .filter((l) => l.percentile !== null)
      .map((l) => ({ exerciseId: l.exerciseId, percentile: l.percentile!.value })),
  );
}
