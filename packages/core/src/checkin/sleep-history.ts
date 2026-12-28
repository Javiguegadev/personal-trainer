import { daysBetween } from '../dates';
import { latestPerDay, type CheckinPoint } from './checkin';

/** The nights of the "Sueño" card on Progress (spec 027 D34). */
export const SLEEP_HISTORY = { days: 28, averageDays: 7, averageMinNights: 3 } as const;

type SleepPoint = Pick<CheckinPoint, 'localDate' | 'sleepMinutes' | 'recordedAt' | 'source'>;

export interface SleepNight {
  localDate: string;
  minutes: number;
  imported: boolean;
}

/**
 * The nights with a sleep of the last 28 days, newest first, and the mean of the last 7 days once there
 * are 3 nights in them.
 */
export function sleepHistory(
  checkins: readonly SleepPoint[],
  today: string,
): { nights: SleepNight[]; averageMinutes: number | null } {
  const age = (localDate: string) => daysBetween(localDate, today);
  const nights = latestPerDay(checkins)
    .flatMap((c): SleepNight[] =>
      c.sleepMinutes !== null && age(c.localDate) >= 0 && age(c.localDate) < SLEEP_HISTORY.days
        ? [
            {
              localDate: c.localDate,
              minutes: c.sleepMinutes,
              imported: c.source === 'health_import',
            },
          ]
        : [],
    )
    .sort((a, b) => b.localDate.localeCompare(a.localDate));
  const recent = nights.filter((n) => age(n.localDate) < SLEEP_HISTORY.averageDays);
  return {
    nights,
    averageMinutes:
      recent.length >= SLEEP_HISTORY.averageMinNights
        ? Math.round(recent.reduce((sum, n) => sum + n.minutes, 0) / recent.length)
        : null,
  };
}
