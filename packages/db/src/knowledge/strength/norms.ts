/**
 * General-population strength norms (spec 024, D4): 1RM / body weight by sex, age band and percentile,
 * as published by The Cooper Institute and reproduced in ACSM's Guidelines for Exercise Testing and
 * Prescription. Typed from the reproduced tables: every value must be checked against the book by the
 * professional (and the license to quote them confirmed) before launch. Measured on machines (the
 * Universal bench press and leg press).
 */
import type { AgeBand, StrengthGroup } from '@pt/contracts';

/** The points of the norms: the 10th to the 90th percentile. */
export const NORM_POINTS = [10, 20, 30, 40, 50, 60, 70, 80, 90] as const;

/** Each band's values at `NORM_POINTS`, lowest first. */
type NormTable = Record<StrengthGroup, Record<AgeBand, readonly number[]>>;

export const COOPER_BENCH: NormTable = {
  male: {
    '18-29': [0.8, 0.88, 0.93, 0.99, 1.06, 1.14, 1.22, 1.32, 1.48],
    '30-39': [0.71, 0.78, 0.83, 0.88, 0.93, 0.98, 1.04, 1.12, 1.24],
    '40-49': [0.65, 0.72, 0.76, 0.8, 0.84, 0.88, 0.93, 1.0, 1.1],
    '50-59': [0.57, 0.63, 0.68, 0.71, 0.75, 0.79, 0.84, 0.9, 0.97],
    '60+': [0.53, 0.57, 0.63, 0.66, 0.68, 0.72, 0.77, 0.82, 0.89],
  },
  female: {
    '18-29': [0.48, 0.51, 0.56, 0.59, 0.65, 0.7, 0.74, 0.8, 0.9],
    '30-39': [0.42, 0.47, 0.51, 0.53, 0.57, 0.6, 0.63, 0.7, 0.76],
    '40-49': [0.38, 0.43, 0.47, 0.5, 0.52, 0.54, 0.57, 0.62, 0.71],
    '50-59': [0.37, 0.39, 0.42, 0.44, 0.46, 0.48, 0.52, 0.55, 0.61],
    '60+': [0.33, 0.38, 0.4, 0.43, 0.45, 0.47, 0.51, 0.54, 0.64],
  },
};

export const COOPER_LEG_PRESS: NormTable = {
  male: {
    '18-29': [1.51, 1.63, 1.74, 1.83, 1.91, 1.97, 2.05, 2.13, 2.27],
    '30-39': [1.43, 1.52, 1.59, 1.65, 1.71, 1.77, 1.85, 1.93, 2.07],
    '40-49': [1.35, 1.44, 1.51, 1.57, 1.62, 1.68, 1.74, 1.82, 1.92],
    '50-59': [1.22, 1.32, 1.39, 1.46, 1.52, 1.58, 1.64, 1.71, 1.8],
    '60+': [1.16, 1.25, 1.3, 1.38, 1.43, 1.49, 1.56, 1.62, 1.73],
  },
  female: {
    '18-29': [1.02, 1.13, 1.23, 1.25, 1.32, 1.36, 1.42, 1.66, 2.05],
    '30-39': [0.94, 1.09, 1.16, 1.21, 1.26, 1.32, 1.47, 1.5, 1.73],
    '40-49': [0.89, 0.97, 1.08, 1.12, 1.19, 1.26, 1.35, 1.46, 1.63],
    '50-59': [0.77, 0.85, 0.95, 1.03, 1.09, 1.18, 1.24, 1.3, 1.51],
    '60+': [0.87, 0.93, 0.98, 1.04, 1.08, 1.15, 1.18, 1.25, 1.4],
  },
};

/**
 * D6: the Cooper leg press was measured on a seated machine; most gyms have a 45° sled, on which people
 * move more weight. The reference multiplies the norm by this factor. A placeholder with no published
 * source: the professional sets it.
 */
export const SLED_FACTOR = 1.5;
