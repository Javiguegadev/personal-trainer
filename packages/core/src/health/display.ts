import type { HealthNight, HeartZones, Locale, Units } from '@pt/contracts';
import { formatNumber } from '../format';
import { HEART } from './heart';

export const METRES_PER_MILE = 1609.344;

/** "8,01 km", or "4.98 mi" for a user of imperial units (spec 040 AC16). */
export function formatDistance(metres: number, units: Units, locale: Locale): string {
  return units === 'imperial'
    ? `${formatNumber(metres / METRES_PER_MILE, locale, 2)} mi`
    : `${formatNumber(metres / 1000, locale, 2)} km`;
}

export type NightSegment = 'deep' | 'light' | 'rem' | 'awake';

/** The parts of the night's bar, deepest first and the time awake last (spec 040 AC15). */
export function nightSegments(night: HealthNight): { key: NightSegment; minutes: number }[] {
  const phases = night.phases;
  if (!phases) return [];
  return [
    { key: 'deep' as const, minutes: phases.deepMinutes },
    { key: 'light' as const, minutes: phases.lightMinutes },
    { key: 'rem' as const, minutes: phases.remMinutes },
    { key: 'awake' as const, minutes: phases.awakeMinutes },
  ].filter((segment) => segment.minutes > 0);
}

/** Each zone with the beats it goes from and, but for the last one, up to (spec 040 AC16). */
export function zoneRows(
  zones: HeartZones,
): { zone: number; from: number; to: number | null; seconds: number }[] {
  const edge = (index: number) =>
    Math.ceil((HEART.zoneFloor + HEART.zoneWidth * index) * zones.estimatedMaxHr - 1e-9);
  return zones.seconds.map((seconds, i) => ({
    zone: i + 1,
    from: edge(i),
    to: i === zones.seconds.length - 1 ? null : edge(i + 1) - 1,
    seconds,
  }));
}
