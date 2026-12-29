import type { HealthMetricsDay, HrvMethod, SafetyFlag } from '@pt/contracts';
import { addDays, daysBetween, lastDays } from '../dates';

/**
 * The user's resting heart rate and variability against their own usual ones (spec 041 AC11–AC15): plain
 * data, never a judgement. It changes no readiness, load or target (ADR 010), and nothing of it leaves the
 * device. Every rule is PROVISIONAL until the professional review.
 */
export const USUAL_RANGE = {
  /** The days before the value that make the range. */
  days: 28,
  /** Under this many days with a value there is no range. */
  minDays: 14,
  /** 8 of 10 days fall between these. */
  lowPercentile: 0.1,
  highPercentile: 0.9,
  /** The least the range reaches to each side of the median: bpm, and a share of the median. */
  restingHrSide: 3,
  hrvSideShare: 0.1,
  /** A value older than this is not "the latest": today and the two days before. */
  recentDays: 3,
} as const;

export type HeartMetric = 'restingHr' | 'hrv';

export interface UsualRange {
  low: number;
  median: number;
  high: number;
}

export type UsualState = 'below' | 'inside' | 'above';

/**
 * The (n + 1)p quantile (Hyndman and Fan's type 6): a new day falls under it with probability p also with few
 * days, where the usual (n − 1)p one gives too narrow a range. Needs 9 values or more for 0.1 and 0.9.
 */
function percentile(sorted: readonly number[], share: number): number {
  const at = (sorted.length + 1) * share - 1;
  const low = Math.floor(at);
  const below = sorted[low]!;
  return below + ((sorted[low + 1] ?? below) - below) * (at - low);
}

/** As the screens write them: whole beats, tenths of a millisecond. */
const rounded = (metric: HeartMetric, value: number) =>
  metric === 'restingHr' ? Math.round(value) : Math.round(value * 10) / 10;

/**
 * Where 8 of 10 of the values of the 28 days before `day` fall, that day left out, or how many days are
 * missing to know it (AC12). `points`: one per day, of one method.
 */
export function usualRange(
  points: readonly { localDate: string; value: number }[],
  day: string,
  metric: HeartMetric,
): { range: UsualRange } | { missingDays: number } {
  const values = points
    .filter((p) => {
      const age = daysBetween(p.localDate, day);
      return age >= 1 && age <= USUAL_RANGE.days;
    })
    .map((p) => p.value)
    .sort((a, b) => a - b);
  if (values.length < USUAL_RANGE.minDays) {
    return { missingDays: USUAL_RANGE.minDays - values.length };
  }
  const median = percentile(values, 0.5);
  const side =
    metric === 'restingHr' ? USUAL_RANGE.restingHrSide : median * USUAL_RANGE.hrvSideShare;
  return {
    range: {
      low: rounded(metric, Math.min(percentile(values, USUAL_RANGE.lowPercentile), median - side)),
      median: rounded(metric, median),
      high: rounded(
        metric,
        Math.max(percentile(values, USUAL_RANGE.highPercentile), median + side),
      ),
    },
  };
}

/** A value on the edge is inside (AC13). */
export function usualState(value: number, range: UsualRange): UsualState {
  return value < range.low ? 'below' : value > range.high ? 'above' : 'inside';
}

/** A pregnancy raises the resting heart rate by itself: its values show without a comparison (AC18). */
export function comparesHeart(flags: readonly SafetyFlag[]): boolean {
  return !flags.includes('pregnancy');
}

/** What the comparison says of the latest value; `hidden` when the profile sees none. */
export type HeartComparison =
  | { kind: 'hidden' }
  | { kind: 'missing'; days: number }
  | { kind: 'known'; range: UsualRange; state: UsualState };

export interface HeartHistory {
  latest: { localDate: string; value: number };
  /** Today's or of the two days before: only then the recovery card shows it (AC11). */
  recent: boolean;
  /** How the variability was measured; null for the resting heart rate. */
  method: HrvMethod | null;
  comparison: HeartComparison;
  /** The last 28 days, oldest first; null is a day without a value (AC15). */
  series: { localDate: string; value: number | null }[];
}

/**
 * One heart value over the last 28 days, or null without any. A variability keeps to the method of the
 * latest value: values of another method count as missing (spec 040 AC9).
 */
export function heartHistory(
  days: readonly Pick<HealthMetricsDay, 'localDate' | 'restingHr' | 'hrv'>[],
  metric: HeartMetric,
  today: string,
  flags: readonly SafetyFlag[],
): HeartHistory | null {
  const all = days
    .flatMap((day) => {
      const value = metric === 'restingHr' ? day.restingHr : (day.hrv?.ms ?? null);
      const method = metric === 'restingHr' ? null : (day.hrv?.method ?? null);
      return value !== null && day.localDate <= today
        ? [{ localDate: day.localDate, value: rounded(metric, value), method }]
        : [];
    })
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
  const latest = all.at(-1);
  if (!latest || latest.localDate <= addDays(today, -USUAL_RANGE.days)) return null;

  const points = all.filter((p) => p.method === latest.method);
  const byDay = new Map(points.map((p) => [p.localDate, p.value]));
  return {
    latest: { localDate: latest.localDate, value: latest.value },
    recent: daysBetween(latest.localDate, today) < USUAL_RANGE.recentDays,
    method: latest.method,
    comparison: comparison(points, latest, metric, flags),
    series: lastDays(today, USUAL_RANGE.days)
      .reverse()
      .map((localDate) => ({ localDate, value: byDay.get(localDate) ?? null })),
  };
}

function comparison(
  points: readonly { localDate: string; value: number }[],
  latest: { localDate: string; value: number },
  metric: HeartMetric,
  flags: readonly SafetyFlag[],
): HeartComparison {
  if (!comparesHeart(flags)) return { kind: 'hidden' };
  const usual = usualRange(points, latest.localDate, metric);
  return 'range' in usual
    ? { kind: 'known', range: usual.range, state: usualState(latest.value, usual.range) }
    : { kind: 'missing', days: usual.missingDays };
}
