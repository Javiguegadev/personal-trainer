import { formatHoursMinutes } from '@pt/core';
import { useI18n } from './useI18n';

/** The time in a heart rate zone, and how strong the colour of each is. */
export function useZoneText() {
  const { t } = useI18n();
  return {
    time: (seconds: number) =>
      seconds > 0 && seconds < 60
        ? t.training.metrics.underMinute
        : formatHoursMinutes(Math.round(seconds / 60)),
    strength: (zone: number) => 0.2 + 0.16 * zone,
  };
}
