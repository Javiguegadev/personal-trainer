import { HEALTH_IMPORT_LIMITS, type HealthSleepDay } from '@pt/contracts';
import { localToday } from '../dates';

/**
 * The night's sleep from Apple Health or Health Connect samples (spec 027 AC7). The device reads the
 * samples and sends only one value per day: raw samples never leave the phone.
 */

/** A sleep sample, whatever its stage: every "asleep" stage (core, deep, REM, light…) is `asleep`. */
export interface HealthSleepSample {
  start: string;
  end: string;
  stage: 'asleep' | 'in_bed' | 'awake';
}

/** Rules of the main sleep (Assumptions; for the professional review). */
export const MAIN_SLEEP = {
  /** Samples this far apart or more are two blocks; a shorter awakening stays in the night (D20). */
  gapMinutes: 180,
  minMinutes: HEALTH_IMPORT_LIMITS.sleepMinutesMin,
  maxMinutes: HEALTH_IMPORT_LIMITS.sleepMinutesMax,
} as const;

/** Where the user's day starts (spec 010 AC6); `timeZone` is for tests, the device omits it. */
export interface HealthDayClock {
  dayStartMinute: number;
  timeZone?: string;
}

const MINUTE_MS = 60_000;

type Interval = [start: number, end: number];

function intervals(samples: readonly HealthSleepSample[]): Interval[] {
  return samples
    .map((s): Interval => [Date.parse(s.start), Date.parse(s.end)])
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start);
}

/** The union of intervals, sorted: overlapping sources count once. */
function union(list: readonly Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Interval[] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** Overlapping or touching: in-bed time right before or after an asleep sample is not sleep. */
const meets = (a: Interval, b: Interval) => a[0] <= b[1] && b[0] <= a[1];

interface Block {
  minutes: number;
  end: number;
}

/**
 * Per local day, the minutes of the main sleep: the asleep samples of every source joined (in-bed
 * time counts only where no source recorded asleep samples), split into blocks where the gap is 3 h
 * or more, and the longest block ending that day. A block sums its sleep, not the awake time inside it
 * (a fragmented night counts whole, D20). A block outside 3–16 h gives no value, never 0.
 * Oldest day first.
 */
export function mainSleepByDay(
  samples: readonly HealthSleepSample[],
  clock: HealthDayClock,
): HealthSleepDay[] {
  const asleep = union(intervals(samples.filter((s) => s.stage === 'asleep')));
  const inBed = union(intervals(samples.filter((s) => s.stage === 'in_bed'))).filter(
    (bed) => !asleep.some((a) => meets(a, bed)),
  );
  const merged = union([...asleep, ...inBed]);

  const blocks: Block[] = [];
  let current: { ms: number; end: number } | null = null;
  for (const [start, end] of merged) {
    if (current && start - current.end < MAIN_SLEEP.gapMinutes * MINUTE_MS) {
      current.ms += end - start;
      current.end = end;
    } else {
      if (current) blocks.push({ minutes: Math.round(current.ms / MINUTE_MS), end: current.end });
      current = { ms: end - start, end };
    }
  }
  if (current) blocks.push({ minutes: Math.round(current.ms / MINUTE_MS), end: current.end });

  const byDay = new Map<string, Block>();
  for (const block of blocks) {
    const day = localToday(new Date(block.end), clock.dayStartMinute, clock.timeZone);
    const kept = byDay.get(day);
    const longer =
      !kept ||
      block.minutes > kept.minutes ||
      (block.minutes === kept.minutes && block.end > kept.end);
    if (longer) byDay.set(day, block);
  }

  return [...byDay.entries()]
    .filter(([, b]) => b.minutes >= MAIN_SLEEP.minMinutes && b.minutes <= MAIN_SLEEP.maxMinutes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([localDate, b]) => ({
      localDate,
      minutes: b.minutes,
      endedAt: new Date(b.end).toISOString(),
    }));
}
