import { describe, expect, it } from 'vitest';
import {
  hasSpelledAmount,
  numberKey,
  numberReadings,
  numbersInText,
  numbersInValue,
  parseNumberToken,
} from './numbers';

describe('parseNumberToken (AC7: separators normalized)', () => {
  it.each([
    ['12', 12],
    ['2.000', 2000],
    ['2,000', 2000],
    ['1.234.567', 1234567],
    ['1,6', 1.6],
    ['1.6', 1.6],
    ['2.0', 2],
    ['0,25', 0.25],
    ['1.234,5', 1234.5],
    ['1,000.5', 1000.5],
  ])('%s → %s', (token, value) => {
    expect(parseNumberToken(token)).toBe(value);
  });
});

describe('numbersInText', () => {
  it('finds every number, without the sign', () => {
    expect(numbersInText('Tu objetivo es de 2.070 kcal: −300 kcal y 1,6 g/kg.')).toEqual([
      2070, 300, 1.6,
    ]);
  });

  it('reads a date as its parts', () => {
    expect(numbersInText('la semana del 2026-11-16')).toEqual([2026, 11, 16]);
  });

  it('has none in plain words', () => {
    expect(numbersInText('Duerme bien esta noche.')).toEqual([]);
  });
});

describe('numbersInValue', () => {
  it('walks objects, arrays and strings', () => {
    const value = { a: 1, b: [2.5, { c: 'Rutina 3' }], d: null, e: true };
    expect(numbersInValue(value).sort()).toEqual([1, 2.5, 3]);
  });

  it('adds the hours of a field in minutes, as an answer says them', () => {
    expect(numbersInValue({ sleepMinutes: 330 })).toEqual([330, 5.5, 5, 30]);
    expect(numbersInValue({ minutesPerSession: 90 })).toEqual([90, 1.5, 1, 30]);
  });
});

describe('numberKey', () => {
  it('ignores the sign and float noise', () => {
    expect(numberKey(-0.4)).toBe(numberKey(0.4));
    expect(numberKey(0.1 + 0.2)).toBe(numberKey(0.3));
  });
});

describe('numberReadings', () => {
  it('reads a single group of 3 digits as thousands or as 3 decimals', () => {
    expect(numberReadings('1,614')).toEqual([1614, 1.614]);
    expect(numberReadings('2.000')).toEqual([2000]);
    expect(numberReadings('1.800')).toEqual([1800]);
    expect(numberReadings('1.234.567')).toEqual([1234567]);
    expect(numberReadings('1,6')).toEqual([1.6]);
  });
});

describe('hasSpelledAmount (domain review)', () => {
  it.each([
    'Tu objetivo son mil doscientas calorías',
    'Puedes bajar tres kilos',
    'Unas quinientas kcal',
    'Un déficit del veinte por ciento',
    'Medio kilo a la semana',
    'About two thousand calories',
    'Lose half a pound a week',
    'Bajaste once kilos',
  ])('finds: %s', (text) => {
    expect(hasSpelledAmount(text)).toBe(true);
  });

  it.each([
    'Haces dos sesiones a la semana',
    'Tres series de 10 kg',
    'Un 20 % de tu gasto',
    'Media hora de paseo',
    'Two or three meals a day',
    // "Media" as the average (eval 2026-11-27).
    'La media de calorías fue de 2320 kcal',
    'Tu media de 2104 kcal está cerca del objetivo',
    'Comes de media unas 2100 kcal',
    // English "once" and a unit inside a word (eval 2026-11-27).
    'Once you log meals, the totals will show where you stand',
    'A physical job and three moderate running sessions a week',
  ])('ignores: %s', (text) => {
    expect(hasSpelledAmount(text)).toBe(false);
  });
});
