import type { SoftStopStatus } from '@pt/contracts';
import {
  formatLongDate,
  formatMinuteOfDay,
  localMinuteOf,
  localToday,
  softStopPaths,
  type SoftStopPaths,
} from '@pt/core';
import { useI18n } from './useI18n';

/**
 * The ways out of the numbers-hidden mode open now (spec 017 AC3, AC4), from the status of `/me`, and
 * "Desde el {fecha} a las {hora} podrás volver a ver las cifras" in the device's date and time while
 * the lift is not open yet. Null without the flag.
 */
export function useSoftStop(
  status: SoftStopStatus | null,
): (SoftStopPaths & { availableFrom: string | null }) | null {
  const { t, format, locale } = useI18n();
  const paths = softStopPaths(status, new Date());
  if (paths === null) return null;
  const { liftFrom } = paths;
  const availableFrom =
    liftFrom === null
      ? null
      : format(t.softStop.availableFrom, {
          date: formatLongDate(localToday(new Date(liftFrom), 0), locale),
          time: formatMinuteOfDay(localMinuteOf(liftFrom), locale),
        });
  return { ...paths, availableFrom };
}
