import {
  HEALTH_IMPORT_LIMITS,
  type HealthNight,
  type HealthSleepDay,
  type HealthSleepPhases,
} from '@pt/contracts';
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
  /** The phase of an asleep sample, when the store says it (spec 040 AC5). */
  phase?: 'light' | 'deep' | 'rem';
  /** The app or device that wrote it: phases of two sources are never mixed (AC6). */
  source?: string;
}

/** Rules of the main sleep (Assumptions; for the professional review). */
export const MAIN_SLEEP = {
  /** Samples this far apart or more are two blocks; a shorter awakening stays in the night (D20). */
  gapMinutes: 180,
  minMinutes: HEALTH_IMPORT_LIMITS.sleepMinutesMin,
  maxMinutes: HEALTH_IMPORT_LIMITS.sleepMinutesMax,
} as const;

/** Rules of the phases (spec 040 AC5, AC6; for the professional review). */
export const SLEEP_PHASES = {
  /** Phases that cover less of the night than this are left out (spec 040 AC6). */
  coverageMin: 0.8,
  /** Time awake that counts as an awakening (spec 040 AC5). */
  awakeningMinutes: 5,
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
  start: number;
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
  return mainBlocks(samples, clock).map(([localDate, b]) => ({
    localDate,
    minutes: b.minutes,
    endedAt: new Date(b.end).toISOString(),
  }));
}

function mainBlocks(
  samples: readonly HealthSleepSample[],
  clock: HealthDayClock,
): [localDate: string, block: Block][] {
  const asleep = union(intervals(samples.filter((s) => s.stage === 'asleep')));
  const inBed = union(intervals(samples.filter((s) => s.stage === 'in_bed'))).filter(
    (bed) => !asleep.some((a) => meets(a, bed)),
  );
  const merged = union([...asleep, ...inBed]);

  const blocks: Block[] = [];
  let current: { ms: number; start: number; end: number } | null = null;
  const close = (b: { ms: number; start: number; end: number }) =>
    blocks.push({ minutes: Math.round(b.ms / MINUTE_MS), start: b.start, end: b.end });
  for (const [start, end] of merged) {
    if (current && start - current.end < MAIN_SLEEP.gapMinutes * MINUTE_MS) {
      current.ms += end - start;
      current.end = end;
    } else {
      if (current) close(current);
      current = { ms: end - start, start, end };
    }
  }
  if (current) close(current);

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
    .sort(([a], [b]) => a.localeCompare(b));
}

/** A day's main sleep with its night, and the source its phases came from. */
export interface MainNight extends HealthSleepDay {
  night: HealthNight;
  source?: string;
}

const minutesOf = (list: readonly Interval[]) =>
  Math.round(list.reduce((sum, [start, end]) => sum + end - start, 0) / MINUTE_MS);

/** The union of the samples inside the block, cut at its ends. */
function inside(samples: readonly HealthSleepSample[], block: Block): Interval[] {
  return union(
    intervals(samples)
      .map(([start, end]): Interval => [Math.max(start, block.start), Math.min(end, block.end)])
      .filter(([start, end]) => end > start),
  );
}

function phasesOf(
  samples: readonly HealthSleepSample[],
  block: Block,
): { phases: HealthSleepPhases; source: string } | null {
  const phased = samples.filter((s) => s.stage === 'asleep' && s.phase !== undefined);
  let best: { source: string; minutes: number } | null = null;
  for (const source of [...new Set(phased.map((s) => s.source ?? ''))].sort()) {
    const minutes = minutesOf(
      inside(
        phased.filter((s) => (s.source ?? '') === source),
        block,
      ),
    );
    if (!best || minutes > best.minutes) best = { source, minutes };
  }
  if (!best || best.minutes < SLEEP_PHASES.coverageMin * block.minutes) return null;

  const { source } = best;
  const own = samples.filter((s) => (s.source ?? '') === source);
  const minutesIn = (phase: HealthSleepSample['phase']) =>
    minutesOf(
      inside(
        own.filter((s) => s.stage === 'asleep' && s.phase === phase),
        block,
      ),
    );
  const awake = inside(
    own.filter((s) => s.stage === 'awake'),
    block,
  );
  // Hours without any sample are not "0 min awake": the source must account for the night.
  const accounted = minutesOf(
    inside(
      own.filter((s) => s.stage === 'awake' || (s.stage === 'asleep' && s.phase !== undefined)),
      block,
    ),
  );
  if (accounted < (SLEEP_PHASES.coverageMin * (block.end - block.start)) / MINUTE_MS) return null;
  return {
    source,
    phases: {
      lightMinutes: minutesIn('light'),
      deepMinutes: minutesIn('deep'),
      remMinutes: minutesIn('rem'),
      awakeMinutes: minutesOf(awake),
      awakenings: awake.filter(
        ([start, end]) => end - start >= SLEEP_PHASES.awakeningMinutes * MINUTE_MS,
      ).length,
    },
  };
}

/**
 * The days of `mainSleepByDay` with their night (spec 040 AC5, AC6): when the main sleep started and
 * ended, and the phases of the source with most of them, null when they cover under 80 % of the sleep.
 */
export function mainNightsByDay(
  samples: readonly HealthSleepSample[],
  clock: HealthDayClock,
): MainNight[] {
  return mainBlocks(samples, clock).map(([localDate, block]) => {
    const phases = phasesOf(samples, block);
    const endedAt = new Date(block.end).toISOString();
    return {
      localDate,
      minutes: block.minutes,
      endedAt,
      night: {
        startedAt: new Date(block.start).toISOString(),
        endedAt,
        phases: phases?.phases ?? null,
      },
      ...(phases ? { source: phases.source } : {}),
    };
  });
}
