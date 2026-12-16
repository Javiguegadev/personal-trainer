import { HEALTH_IMPORT_LIMITS, type HealthImportResponse } from '@pt/contracts';
import { addDays } from '../dates';

/** When the device reads Apple Health or Health Connect (spec 027 AC4, D6). */
export const HEALTH_SYNC = {
  /** Coming back to the app syncs at most once in this many minutes. */
  foregroundMinutes: 15,
} as const;

/** Why a sync would run: the app came to the foreground, a pull-to-refresh on Today, or "Conectar". */
export type HealthSyncReason = 'foreground' | 'refresh' | 'connect';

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
