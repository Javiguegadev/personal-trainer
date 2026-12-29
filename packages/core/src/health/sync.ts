import { HEALTH_IMPORT_LIMITS, type HealthImportResponse } from '@pt/contracts';
import { addDays, localToday } from '../dates';
import type { HealthDayClock } from './sleep';

/** When the device reads Apple Health or Health Connect (spec 027 AC4, D6). */
export const HEALTH_SYNC = {
  /** Coming back to the app syncs at most once in this many minutes. */
  foregroundMinutes: 15,
  /** The whole window is read again this often: a permission given later brings no change (D33). */
  fullReadHours: 24,
  /** The daily read looks again at the heart rate of the workouts this recent: it may come late. */
  recentMetricsDays: 3,
} as const;

/**
 * Why a sync would run: the app came to the foreground, a pull-to-refresh on Today, "Conectar", or "Leer
 * ahora", which reads the 28 days again.
 */
export type HealthSyncReason = 'foreground' | 'refresh' | 'connect' | 'full';

export function healthSyncDue(input: {
  reason: HealthSyncReason;
  lastSyncAt: string | null;
  now: Date;
}): boolean {
  if (input.reason !== 'foreground' || input.lastSyncAt === null) return true;
  const elapsed = input.now.getTime() - Date.parse(input.lastSyncAt);
  // A last sync "in the future" means the clock went back: sync rather than wait.
  return elapsed < 0 || elapsed >= HEALTH_SYNC.foregroundMinutes * 60_000;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a sync reads the 28 days instead of what changed (D33). HealthKit neither says which types were
 * refused nor reports the older samples of a type allowed after "Conectar": only a full read finds them.
 */
export function healthFullReadDue(input: {
  reason: HealthSyncReason;
  lastFullAt: string | null;
  now: Date;
}): boolean {
  if (input.reason === 'full' || input.reason === 'connect' || input.lastFullAt === null)
    return true;
  const elapsed = input.now.getTime() - Date.parse(input.lastFullAt);
  return elapsed < 0 || elapsed >= HEALTH_SYNC.fullReadHours * 60 * 60_000;
}

/**
 * A full read (the first sync, a lost anchor, an expired token; D7): samples from one day before the
 * 28-day window, so the first night is whole, and only the summaries of the window's days are sent.
 */
export function healthReadRange(input: { now: Date; today: string }): {
  from: string;
  firstDay: string;
} {
  const days = HEALTH_IMPORT_LIMITS.windowDays;
  return {
    from: new Date(input.now.getTime() - (days + 1) * DAY_MS).toISOString(),
    firstDay: addDays(input.today, -(days - 1)),
  };
}

/**
 * Workouts started from here get their heart rate and distance read (spec 040): every one of the
 * read, but only the last 3 days in the daily read of the 28 days, which is many samples.
 */
export function healthMetricsFrom(input: {
  reason: HealthSyncReason;
  full: boolean;
  firstFull: boolean;
  from: string;
  now: Date;
}): string {
  if (!input.full || input.firstFull || input.reason === 'full' || input.reason === 'connect')
    return input.from;
  const recent = input.now.getTime() - HEALTH_SYNC.recentMetricsDays * DAY_MS;
  return new Date(Math.max(recent, Date.parse(input.from))).toISOString();
}

/**
 * After an incremental read, the days it touched are read again whole (review of the core step): a
 * night or a day's first weight is never summarised from a delta. `touched` holds the time that dates
 * each changed sample (a sleep's end, a weight's reading, a workout's start). The samples are read
 * from two days before the earliest one (the day's start is at most a day before it, and its night
 * starts the evening before) and only its local day onwards is sent. Null when nothing changed.
 */
export function healthRereadRange(input: {
  touched: readonly string[];
  now: Date;
  today: string;
  clock: HealthDayClock;
}): { from: string; firstDay: string } | null {
  const times = input.touched.map((at) => Date.parse(at)).filter((at) => Number.isFinite(at));
  if (times.length === 0) return null;
  // A sample dated later than now (a wrong clock) counts as now.
  const earliest = Math.min(...times, input.now.getTime());
  const window = healthReadRange({ now: input.now, today: input.today });
  const day = localToday(new Date(earliest), input.clock.dayStartMinute, input.clock.timeZone);
  if (day <= window.firstDay) return window;
  return {
    from: new Date(Math.max(earliest - 2 * DAY_MS, Date.parse(window.from))).toISOString(),
    firstDay: day < input.today ? day : input.today,
  };
}

/** What a sync brought, for "Salud conectada" ("2 noches, 1 peso, 3 entrenamientos", AC5). */
export function healthSummaryCounts(response: HealthImportResponse): {
  nights: number;
  weights: number;
  workouts: number;
} {
  return {
    nights: response.sleep.written.length,
    weights: response.weights.written.length,
    workouts: response.workouts.written.length,
  };
}

/** How long ago the last sync was, for "Hace 5 min" (AC5). */
export type SyncAgo = { unit: 'now' } | { unit: 'minutes' | 'hours' | 'days'; value: number };

export function syncAgo(input: { at: string; now: Date }): SyncAgo {
  const minutes = Math.floor((input.now.getTime() - Date.parse(input.at)) / 60_000);
  // Under a minute, or a last sync "in the future" after the clock went back.
  if (!Number.isFinite(minutes) || minutes < 1) return { unit: 'now' };
  if (minutes < 60) return { unit: 'minutes', value: minutes };
  if (minutes < 24 * 60) return { unit: 'hours', value: Math.floor(minutes / 60) };
  return { unit: 'days', value: Math.floor(minutes / (24 * 60)) };
}
