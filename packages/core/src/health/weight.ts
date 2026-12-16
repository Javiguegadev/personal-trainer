import { PROFILE_LIMITS, type HealthWeightDay } from '@pt/contracts';
import { localToday } from '../dates';
import { roundTo } from '../units';
import type { HealthDayClock } from './sleep';

/** A weight reading of Apple Health or Health Connect, asked for in kilograms. */
export interface HealthWeightSample {
  measuredAt: string;
  kg: number;
}

/**
 * The first reading of each local day (spec 027 AC10): the morning one, the most comparable. Readings
 * outside 30–300 kg are dropped first; the value is rounded to 0.1 kg like a typed weight. Oldest day
 * first.
 */
export function dailyWeights(
  samples: readonly HealthWeightSample[],
  clock: HealthDayClock,
): HealthWeightDay[] {
  const first = new Map<string, { at: number; kg: number }>();
  for (const sample of samples) {
    const at = Date.parse(sample.measuredAt);
    if (!Number.isFinite(at) || !Number.isFinite(sample.kg)) continue;
    const kg = roundTo(sample.kg, 1);
    if (kg < PROFILE_LIMITS.weightKg.min || kg > PROFILE_LIMITS.weightKg.max) continue;
    const day = localToday(new Date(at), clock.dayStartMinute, clock.timeZone);
    const kept = first.get(day);
    if (!kept || at < kept.at) first.set(day, { at, kg });
  }
  return [...first.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([localDate, { at, kg }]) => ({
      localDate,
      weightKg: kg,
      measuredAt: new Date(at).toISOString(),
    }));
}
