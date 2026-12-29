import {
  HEALTH_IMPORT_LIMITS,
  type HealthHeartDay,
  type HealthWorkoutMetrics,
  type HeartZones,
  type HrvMethod,
} from '@pt/contracts';
import { localToday } from '../dates';
import type { HealthDayClock, MainNight } from './sleep';

/**
 * Heart rate and variability read from Apple Health or Health Connect (spec 040), summarised on the
 * device: plain data, never a judgement. Nothing here changes the readiness, the load or a target (ADR
 * 010).
 */

/** Rules of the heart values (Assumptions; for the professional review). */
export const HEART = {
  /** A reading counts until the next one, this long at most. */
  readingSecondsMax: 120,
  /** Readings that cover less of the workout than this give no zones. */
  zoneCoverageMin: 0.7,
  /** Readings that cover less of it than this give no average or maximum: they would not be its own. */
  averageCoverageMin: 0.5,
  /** Readings for longer than the workout lasted include its pauses: the zones would not add up. */
  zoneCoverageMax: 1.1,
  /** The first zone starts here; each one is 10 % wide, and the last has no top. */
  zoneFloor: 0.5,
  zoneWidth: 0.1,
} as const;

/** One value of the store, with the app or device that wrote it. */
export interface HealthReading {
  at: string;
  value: number;
  source?: string;
}

/** 208 − 0.7 × age (Tanaka 2001), in adults: an estimate, often off by 10 beats or more. */
export function estimatedMaxHeartRate(ageYears: number): number {
  return Math.round(208 - 0.7 * ageYears);
}

/** Readings with a real time and a value in range; one out of range is dropped alone. */
function valid(readings: readonly HealthReading[], min: number, max: number): HealthReading[] {
  return readings.filter(
    (r) =>
      Number.isFinite(Date.parse(r.at)) &&
      Number.isFinite(r.value) &&
      r.value >= min &&
      r.value <= max,
  );
}

function bySource(readings: readonly HealthReading[]): Map<string, HealthReading[]> {
  const sources = new Map<string, HealthReading[]>();
  for (const reading of readings) {
    const source = reading.source ?? '';
    const own = sources.get(source);
    if (own) own.push(reading);
    else sources.set(source, [reading]);
  }
  return sources;
}

/** The readings of one source: `preferred` when it has any, or else the one with most. */
function oneSource(readings: readonly HealthReading[], preferred?: string): HealthReading[] {
  const sources = bySource(readings);
  if (preferred !== undefined && sources.has(preferred)) return sources.get(preferred)!;
  const [first] = [...sources.entries()].sort(
    ([a, x], [b, y]) => y.length - x.length || a.localeCompare(b),
  );
  return first ? first[1] : [];
}

const byTime = (a: HealthReading, b: HealthReading) => Date.parse(a.at) - Date.parse(b.at);

/**
 * Per local day, the last resting heart rate and the mean variability of the readings inside the main
 * sleep that ends that day (AC8): without that sleep there is no variability. Oldest day first; a day
 * with neither is left out.
 */
export function heartDays(input: {
  resting: readonly HealthReading[];
  hrv: { method: HrvMethod; readings: readonly HealthReading[] };
  nights: readonly MainNight[];
  clock: HealthDayClock;
}): HealthHeartDay[] {
  const limits = HEALTH_IMPORT_LIMITS;
  const nights = new Map(input.nights.map((n) => [n.localDate, n]));
  const days = new Map<string, HealthHeartDay>();
  const dayOf = (localDate: string) =>
    days.get(localDate) ?? { localDate, restingHr: null, hrv: null };

  const resting = new Map<string, HealthReading[]>();
  for (const r of valid(input.resting, limits.restingHrMin, limits.restingHrMax)) {
    // By calendar day: the store gives one value a day, often stamped just after midnight.
    const day = localToday(new Date(r.at), 0, input.clock.timeZone);
    resting.set(day, [...(resting.get(day) ?? []), r]);
  }
  for (const [localDate, readings] of resting) {
    const last = oneSource(readings, nights.get(localDate)?.source).sort(byTime).at(-1)!;
    days.set(localDate, { ...dayOf(localDate), restingHr: Math.round(last.value) });
  }

  const hrv = valid(input.hrv.readings, limits.hrvMsMin, limits.hrvMsMax);
  for (const night of nights.values()) {
    const from = Date.parse(night.night.startedAt);
    const to = Date.parse(night.night.endedAt);
    const inside = hrv.filter((r) => Date.parse(r.at) >= from && Date.parse(r.at) <= to);
    const readings = oneSource(inside, night.source);
    if (readings.length === 0) continue;
    const mean = readings.reduce((sum, r) => sum + r.value, 0) / readings.length;
    days.set(night.localDate, {
      ...dayOf(night.localDate),
      hrv: { ms: Math.round(mean * 10) / 10, method: input.hrv.method },
    });
  }
  return [...days.values()].sort((a, b) => a.localDate.localeCompare(b.localDate));
}

/** The readings of the workout by one source, each with the seconds it stands for. */
interface Timeline {
  readings: { bpm: number; seconds: number }[];
  covered: number;
}

/** The source that covers most of the workout: a strap worn 15 min may give more readings than a watch. */
function timeline(
  readings: readonly HealthReading[],
  workout: { startedAt: string; endedAt: string },
): Timeline {
  const start = Date.parse(workout.startedAt);
  const end = Date.parse(workout.endedAt);
  const inside = valid(
    readings,
    HEALTH_IMPORT_LIMITS.workoutHrMin,
    HEALTH_IMPORT_LIMITS.workoutHrMax,
  ).filter((r) => Date.parse(r.at) >= start && Date.parse(r.at) <= end);
  let best: Timeline = { readings: [], covered: 0 };
  for (const own of [...bySource(inside).values()]) {
    const sorted = [...own].sort(byTime);
    const line = sorted.map((reading, i) => {
      const next = i + 1 < sorted.length ? Date.parse(sorted[i + 1]!.at) : end;
      const seconds = Math.min((next - Date.parse(reading.at)) / 1000, HEART.readingSecondsMax);
      return { bpm: reading.value, seconds };
    });
    const covered = line.reduce((sum, r) => sum + r.seconds, 0);
    if (covered > best.covered) best = { readings: line, covered };
  }
  return best;
}

/**
 * The seconds in each of the five zones (AC11): 50–60 %, 60–70 %, 70–80 %, 80–90 % and over 90 % of the
 * estimated maximum. Time under 50 % is in no zone. Null when the readings cover less than 70 % of the
 * workout, when they go on through its pauses, or without a maximum (pregnancy, under 18, an unknown age).
 */
export function heartRateZones(
  readings: readonly HealthReading[],
  workout: { startedAt: string; endedAt: string; minutes: number },
  maxHr: number | null,
): HeartZones | null {
  if (maxHr === null || workout.minutes <= 0) return null;
  const line = timeline(readings, workout);
  const coverage = line.covered / (workout.minutes * 60);
  if (coverage < HEART.zoneCoverageMin || coverage > HEART.zoneCoverageMax) return null;
  const seconds = Array.from({ length: HEALTH_IMPORT_LIMITS.heartZones }, () => 0);
  for (const { bpm, seconds: lasted } of line.readings) {
    // Tenths of a percent: 0.7 / 0.1 is not 7 in floating point.
    const permille = Math.floor((bpm / maxHr) * 1000 + 1e-6);
    const zone = Math.floor((permille - HEART.zoneFloor * 1000) / (HEART.zoneWidth * 1000));
    if (zone >= 0) seconds[Math.min(zone, seconds.length - 1)]! += lasted;
  }
  const longest = HEALTH_IMPORT_LIMITS.workoutMinutesMax * 60;
  return {
    seconds: seconds.map((s) => Math.min(Math.round(s), longest)),
    estimatedMaxHr: maxHr,
  };
}

/** What the store has of one workout, before the summary: its distance and its heart rate readings. */
export interface RawWorkoutMetrics {
  distanceM: number | null;
  heart: readonly HealthReading[];
}

/** No value at all: nothing to send or to write. */
export const emptyMetrics = (m: HealthWorkoutMetrics): boolean =>
  m.distanceM === null && m.avgHr === null && m.maxHr === null && m.zones === null;

/** The summary of a workout's distance and heart rate (AC10, AC11), or null without any value. */
export function workoutMetrics(
  raw: RawWorkoutMetrics,
  workout: { startedAt: string; endedAt: string; minutes: number },
  maxHr: number | null,
): HealthWorkoutMetrics | null {
  const distance = raw.distanceM === null ? NaN : Math.round(raw.distanceM);
  const line = timeline(raw.heart, workout);
  const enough =
    line.covered > 0 && line.covered >= HEART.averageCoverageMin * workout.minutes * 60;
  const metrics: HealthWorkoutMetrics = {
    distanceM: distance >= 1 && distance <= HEALTH_IMPORT_LIMITS.distanceMMax ? distance : null,
    // By time: a watch reads more often when the heart speeds up.
    avgHr: enough
      ? Math.round(line.readings.reduce((s, r) => s + r.bpm * r.seconds, 0) / line.covered)
      : null,
    maxHr: enough ? Math.round(Math.max(...line.readings.map((r) => r.bpm))) : null,
    zones: heartRateZones(raw.heart, workout, maxHr),
  };
  return emptyMetrics(metrics) ? null : metrics;
}
