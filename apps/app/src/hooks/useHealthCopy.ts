import type { HealthPlatform, Workout } from '@pt/contracts';
import { formatList, formatMinuteOfDay, syncAgo } from '@pt/core';
import { deviceHealthPlatform } from '@/lib/health/source';
import { useHealthState, type HealthCounts } from '@/lib/health/state';
import { useI18n } from './useI18n';

/**
 * The words of the health import (spec 027): the store by its name on each platform ("Salud" on iOS,
 * "Health Connect" on Android, "tu app de salud" on the web), how long ago it was read and what a
 * sync brought or a delete removed ("2 noches, 1 peso y 3 entrenamientos", AC5). Under `ed_soft_stop`
 * nothing here talks about weight.
 *
 * The source lines (AC9, AC12, AC15): a workout keeps the store it came from; a check-in's sleep and a
 * weight do not, so they are named after this device's store (the connected one, else the platform's).
 */
export function useHealthCopy() {
  const { t, format, locale } = useI18n();
  const h = t.health;
  const plural = (count: number, one: string, other: string) =>
    count === 1 ? one : format(other, { count: String(count) });
  const devicePlatform = useHealthState().platform ?? deviceHealthPlatform;
  const duration = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0
      ? format(h.durationHours, { hours: String(hours) })
      : format(h.duration, { hours: String(hours), minutes: String(rest) });
  };
  return {
    /** "7 h 18 min". */
    duration,
    /** A moment as this phone's clock shows it: "23:20". */
    clock: (at: string) => {
      const date = new Date(at);
      return formatMinuteOfDay(date.getHours() * 60 + date.getMinutes(), locale);
    },
    platformName: (platform: HealthPlatform | null | undefined) => h.platform[platform ?? 'none'],
    ago: (at: string, now = new Date()) => {
      const ago = syncAgo({ at, now });
      if (ago.unit === 'now') return h.ago.now;
      if (ago.unit === 'minutes') return plural(ago.value, h.ago.minutesOne, h.ago.minutesOther);
      if (ago.unit === 'hours') return plural(ago.value, h.ago.hoursOne, h.ago.hoursOther);
      return plural(ago.value, h.ago.daysOne, h.ago.daysOther);
    },
    /**
     * "6 h 42 min · Salud" and what a screen reader says, for an imported sleep (AC9). Someone else's
     * check-in (a professional's client, spec 022) was not imported on this device: "Importado".
     */
    importedSleep: (minutes: number, onThisDevice = true) => {
      const platform = onThisDevice ? devicePlatform : null;
      return {
        text: format(h.importedSleep, {
          duration: duration(minutes),
          source: h.source[platform ?? 'none'],
        }),
        a11y: format(h.importedSleepA11y, {
          platform: h.platform[platform ?? 'none'],
          duration: duration(minutes),
        }),
      };
    },
    /** The mark of an imported weight in the weight list (AC12). */
    importedWeight: () => ({
      text: h.source[devicePlatform ?? 'none'],
      a11y: format(h.importedFrom, { platform: h.platform[devicePlatform ?? 'none'] }),
    }),
    /** "Carrera 48 min (Salud)": a workout in a short list, as the week view (AC15). */
    markWorkout: (text: string, workout: Pick<Workout, 'importPlatform'>): string =>
      workout.importPlatform === null
        ? text
        : format(h.marked, { text, source: h.source[workout.importPlatform] }),
    /** "Importado de Salud · Garmin Connect" (AC15); null for a workout that was not imported. */
    workoutSource: (workout: Pick<Workout, 'importPlatform' | 'originName'>): string | null => {
      if (workout.importPlatform === null) return null;
      const platform = h.platform[workout.importPlatform];
      return workout.originName
        ? format(h.importedFromApp, { platform, app: workout.originName })
        : format(h.importedFrom, { platform });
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
