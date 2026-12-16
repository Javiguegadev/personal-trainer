import type { HealthPlatform } from '@pt/contracts';
import { formatList, syncAgo } from '@pt/core';
import type { HealthCounts } from '@/lib/health/state';
import { useI18n } from './useI18n';

/**
 * The words of the health import (spec 027): the store by its name on each platform ("Salud" on iOS,
 * "Health Connect" on Android, "tu app de salud" on the web), how long ago it was read and what a
 * sync brought or a delete removed ("2 noches, 1 peso y 3 entrenamientos", AC5). Under `ed_soft_stop`
 * nothing here talks about weight.
 */
export function useHealthCopy() {
  const { t, format, locale } = useI18n();
  const h = t.health;
  const plural = (count: number, one: string, other: string) =>
    count === 1 ? one : format(other, { count: String(count) });
  return {
    platformName: (platform: HealthPlatform | null | undefined) => h.platform[platform ?? 'none'],
    ago: (at: string, now = new Date()) => {
      const ago = syncAgo({ at, now });
      if (ago.unit === 'now') return h.ago.now;
      if (ago.unit === 'minutes') return plural(ago.value, h.ago.minutesOne, h.ago.minutesOther);
      if (ago.unit === 'hours') return plural(ago.value, h.ago.hoursOne, h.ago.hoursOther);
      return plural(ago.value, h.ago.daysOne, h.ago.daysOther);
    },
    /** Null when nothing was counted. */
    counts: (counts: HealthCounts, hideWeight: boolean): string | null => {
      const items = [
        counts.nights > 0 ? plural(counts.nights, h.counts.nightsOne, h.counts.nightsOther) : null,
        counts.weights > 0 && !hideWeight
          ? plural(counts.weights, h.counts.weightsOne, h.counts.weightsOther)
          : null,
        counts.workouts > 0
          ? plural(counts.workouts, h.counts.workoutsOne, h.counts.workoutsOther)
          : null,
      ].filter((item): item is string => item !== null);
      return items.length > 0 ? formatList(items, locale) : null;
    },
  };
}
