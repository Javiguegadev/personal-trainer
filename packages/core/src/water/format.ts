import type { Locale, Units } from '@pt/contracts';
import { formatNumber } from '../format';
import { mlToFlOz } from '../units';

/**
 * Water amounts at the UI edge (spec 023 Units): metric users see litres with one decimal ("2,4")
 * and entries in ml ("250"); imperial users see US fluid ounces ("81"). The unit's word comes from
 * i18n.
 */

export type WaterVolumeUnit = 'l' | 'ml' | 'fl_oz';

export interface WaterVolume {
  value: string;
  unit: WaterVolumeUnit;
}

function oneDecimal(value: number, locale: Locale): string {
  const text = (Math.round((value + Number.EPSILON) * 10) / 10).toFixed(1);
  return locale === 'es' ? text.replace('.', ',') : text;
}

/** A total, a target or a part: "2,4" L, or "81" fl oz. The sign of a part is the caller's. */
export function formatWaterVolume(ml: number, units: Units, locale: Locale): WaterVolume {
  if (units === 'imperial') {
    return { value: formatNumber(Math.round(mlToFlOz(Math.abs(ml))), locale), unit: 'fl_oz' };
  }
  return { value: oneDecimal(Math.abs(ml) / 1000, locale), unit: 'l' };
}

/** One entry of the detail: "250" ml, or "8" fl oz. */
export function formatWaterEntry(ml: number, units: Units, locale: Locale): WaterVolume {
  if (units === 'imperial') {
    return { value: formatNumber(Math.round(mlToFlOz(ml)), locale), unit: 'fl_oz' };
  }
  return { value: formatNumber(ml, locale), unit: 'ml' };
}
