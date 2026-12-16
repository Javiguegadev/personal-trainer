import type { LengthMeasurement, WeightMeasurement } from '@pt/contracts';

export const KG_PER_LB = 0.45359237;
export const CM_PER_INCH = 2.54;
/** A US fluid ounce (spec 023: water for imperial users). */
export const ML_PER_FL_OZ = 29.5735295625;

/** Round to a fixed number of decimals, avoiding binary float artifacts (e.g. 1.005). */
export function roundTo(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function lbToKg(lb: number): number {
  return lb * KG_PER_LB;
}

export function kgToLb(kg: number): number {
  return kg / KG_PER_LB;
}

export function mlToFlOz(ml: number): number {
  return ml / ML_PER_FL_OZ;
}

export function flOzToMl(flOz: number): number {
  return flOz * ML_PER_FL_OZ;
}

export function inchToCm(inches: number): number {
  return inches * CM_PER_INCH;
}

export function cmToInch(cm: number): number {
  return cm / CM_PER_INCH;
}

/** Converts a length as the user said it to centimetres (AC9). */
export function toCm(m: LengthMeasurement): number {
  switch (m.unit) {
    case 'cm':
      return m.value;
    case 'm':
      return m.value * 100;
    case 'in':
      return inchToCm(m.value);
    case 'ft_in':
      return inchToCm(m.feet * 12 + m.inches);
  }
}

/** Converts a weight as the user said it to kilograms (AC9). */
export function toKg(m: WeightMeasurement): number {
  return m.unit === 'kg' ? m.value : lbToKg(m.value);
}

/** Centimetres as whole feet and rounded inches (178 cm → 5 ft 10 in), for imperial display. */
export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const totalInches = Math.round(cmToInch(cm));
  return { feet: Math.floor(totalInches / 12), inches: totalInches % 12 };
}
