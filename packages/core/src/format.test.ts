import { describe, expect, it } from 'vitest';
import {
  formatDecimal,
  formatList,
  formatLongDate,
  formatMinuteOfDay,
  formatNumber,
  formatShortDate,
  formatWeekdayDay,
  formatWeekdayLongDay,
  momentParts,
  nameInSentence,
  parseDecimal,
} from './format';

describe('parseDecimal', () => {
  it('accepts a decimal comma or point (AC9: Spanish formats)', () => {
    expect(parseDecimal('1,75')).toBe(1.75);
    expect(parseDecimal(' 64.5 ')).toBe(64.5);
    expect(parseDecimal('80')).toBe(80);
  });

  it('rejects anything that is not a plain positive number', () => {
    for (const text of ['', 'abc', '1,2,3', '-5', '5 kg', '1.000,5']) {
      expect(parseDecimal(text), text).toBeNull();
    }
  });
});

describe('formatDecimal', () => {
  it('uses the locale decimal separator and drops trailing zeros', () => {
    expect(formatDecimal(64.5, 'es')).toBe('64,5');
    expect(formatDecimal(64.5, 'en')).toBe('64.5');
    expect(formatDecimal(70, 'es')).toBe('70');
    expect(formatDecimal(176.37, 'en', 0)).toBe('176');
  });
});

describe('formatNumber', () => {
  it('groups thousands per locale', () => {
    expect(formatNumber(2140, 'en')).toBe('2,140');
    // es-ES groups only from five digits (CLDR minimumGroupingDigits = 2, RAE).
    expect(formatNumber(1690, 'es')).toBe('1690');
    expect(formatNumber(12140, 'es')).toBe('12.140');
    expect(formatNumber(1.65, 'es', 2)).toBe('1,65');
  });
});

describe('date labels', () => {
  // 13 November 2026 is a Friday.
  it('formats a day in the user language without moving it to another day', () => {
    expect(formatLongDate('2026-11-13', 'es')).toMatch(/viernes.*13.*noviembre/);
    expect(formatLongDate('2026-11-13', 'en')).toMatch(/Friday.*13.*November/);
    expect(formatShortDate('2026-11-01', 'es')).toMatch(/^1 nov/);
    expect(formatShortDate('2025-11-13', 'en', true)).toMatch(/13 Nov.*2025/);
    expect(formatWeekdayDay('2026-11-13', 'es')).toMatch(/vie.*13/);
    expect(formatWeekdayLongDay('2026-11-13', 'es')).toMatch(/^viernes,? 13$/);
    expect(formatWeekdayLongDay('2026-11-13', 'en')).toMatch(/Friday.*13/);
  });
});

describe('formatList', () => {
  it('joins with commas and the locale conjunction', () => {
    expect(formatList([], 'es')).toBe('');
    expect(formatList(['fútbol'], 'es')).toBe('fútbol');
    expect(formatList(['fútbol', 'pádel'], 'es')).toBe('fútbol y pádel');
    expect(formatList(['fútbol', 'pádel', 'tenis'], 'es')).toBe('fútbol, pádel y tenis');
    expect(formatList(['football', 'padel', 'tennis'], 'en')).toBe('football, padel and tennis');
  });

  it('uses "e" before an /i/ sound in Spanish', () => {
    expect(formatList(['fútbol', 'hípica'], 'es')).toBe('fútbol e hípica');
    expect(formatList(['tenis', 'Ironman'], 'es')).toBe('tenis e Ironman');
    // "hie-" and "hia-" start with a consonant sound: "y" stays.
    expect(formatList(['tenis', 'hielo'], 'es')).toBe('tenis y hielo');
  });
});

describe('formatMinuteOfDay', () => {
  it('writes 24 h in Spanish and 12 h in English (spec 010 Units)', () => {
    expect(formatMinuteOfDay(0, 'es')).toBe('00:00');
    expect(formatMinuteOfDay(480, 'es')).toBe('08:00');
    expect(formatMinuteOfDay(1110, 'es')).toBe('18:30');
    expect(formatMinuteOfDay(0, 'en')).toBe('12:00 AM');
    expect(formatMinuteOfDay(720, 'en')).toBe('12:00 PM');
    expect(formatMinuteOfDay(1110, 'en')).toBe('6:30 PM');
    expect(formatMinuteOfDay(1439, 'en')).toBe('11:59 PM');
  });
});

describe('momentParts', () => {
  // Local times, so the test holds in any time zone.
  const now = new Date(2026, 11, 9, 12, 0);

  it('names today, yesterday and tomorrow, with the local time (spec 022 AC9)', () => {
    expect(momentParts(new Date(2026, 11, 9, 10, 42), now, 'es')).toEqual({
      day: 'today',
      date: '9 dic',
      time: '10:42',
    });
    expect(momentParts(new Date(2026, 11, 8, 23, 59), now, 'es').day).toBe('yesterday');
    expect(momentParts(new Date(2026, 11, 10, 0, 5), now, 'en')).toEqual({
      day: 'tomorrow',
      date: '10 Dec',
      time: '12:05 AM',
    });
  });

  it('gives the date of any other day, with the year when it is not this year', () => {
    expect(momentParts(new Date(2026, 11, 3, 9, 7), now, 'es')).toEqual({
      day: 'other',
      date: '3 dic',
      time: '09:07',
    });
    expect(momentParts(new Date(2025, 11, 31, 18, 30), now, 'es').date).toBe('31 dic 2025');
  });
});

describe('nameInSentence', () => {
  it('lowers the first letter of a name inside a sentence', () => {
    expect(nameInSentence('Press de banca', 'es')).toBe('press de banca');
    expect(nameInSentence('Élévations latérales', 'es')).toBe('élévations latérales');
    expect(nameInSentence('Bench press', 'en')).toBe('bench press');
  });

  it('keeps an acronym and a name already in lower case', () => {
    expect(nameInSentence('RDL con mancuernas', 'es')).toBe('RDL con mancuernas');
    expect(nameInSentence('EZ bar curl', 'en')).toBe('EZ bar curl');
    expect(nameInSentence('curl martillo', 'es')).toBe('curl martillo');
  });
});
