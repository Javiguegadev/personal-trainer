import type { Units } from '@pt/contracts';
import { formatWaterEntry, formatWaterVolume, type WaterVolume } from '@pt/core';
import { useI18n } from './useI18n';

/**
 * Water amounts as the user reads them (spec 023 Units): totals and targets in litres with one
 * decimal ("2,4 L"), entries in ml ("250 ml"); US fluid ounces for imperial users.
 */
export function useWaterFormat(units: Units) {
  const { t, format, locale } = useI18n();
  const withUnit = ({ value, unit }: WaterVolume) =>
    format(t.water.value, { value, unit: t.water.units[unit] });
  return {
    /** "2,4 L" / "81 fl oz". The sign of a part is the caller's. */
    volume: (ml: number) => withUnit(formatWaterVolume(ml, units, locale)),
    /** "250 ml" / "8 fl oz". */
    entry: (ml: number) => withUnit(formatWaterEntry(ml, units, locale)),
    /** The number and the unit's word apart, for "1,2 de 2,4 L". */
    parts: (ml: number) => {
      const volume = formatWaterVolume(ml, units, locale);
      return { value: volume.value, unit: t.water.units[volume.unit] };
    },
    entryParts: (ml: number) => {
      const volume = formatWaterEntry(ml, units, locale);
      return { value: volume.value, unit: t.water.units[volume.unit] };
    },
  };
}
