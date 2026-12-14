import { describe, expect, it } from 'vitest';
import { formatWaterEntry, formatWaterVolume } from './format';
import {
  canEditWaterDay,
  checkWaterDay,
  checkWaterDayLimit,
  checkWaterWrite,
  waterAmountToMl,
  waterAmountUnits,
} from './write';

const NOW = new Date('2026-12-14T11:00:00.000Z');
const TODAY = '2026-12-14';

describe('water writes and reads (spec 023 AC10, AC12)', () => {
  it('accepts today and a day within a year', () => {
    expect(checkWaterDay({ localDate: TODAY, today: TODAY }, NOW)).toBeNull();
    expect(checkWaterDay({ localDate: '2025-12-14', today: TODAY }, NOW)).toBeNull();
  });

  it('refuses a future day, a day more than a year back, and an implausible today', () => {
    expect(checkWaterDay({ localDate: '2026-12-15', today: TODAY }, NOW)).toEqual({
      localDate: 'in_future',
    });
    expect(checkWaterDay({ localDate: '2025-12-12', today: TODAY }, NOW)).toEqual({
      localDate: 'too_old',
    });
    expect(checkWaterDay({ localDate: TODAY, today: '2026-12-20' }, NOW)).toEqual({
      today: 'implausible',
    });
  });

  it('refuses a device clock more than a day ahead', () => {
    const write = { localDate: TODAY, today: TODAY, recordedAt: '2026-12-16T11:00:00.000Z' };
    expect(checkWaterWrite(write, NOW)).toEqual({ recordedAt: 'in_future' });
    expect(checkWaterWrite({ ...write, recordedAt: NOW.toISOString() }, NOW)).toBeNull();
  });

  it('refuses an entry that takes the day above 10 L (AC10)', () => {
    expect(checkWaterDayLimit(9500, 500)).toBeNull();
    expect(checkWaterDayLimit(9600, 500)).toEqual({ ml: 'day_limit' });
  });

  it('lets the app edit today and the 6 days before only', () => {
    expect(canEditWaterDay(TODAY, TODAY)).toBe(true);
    expect(canEditWaterDay('2026-12-08', TODAY)).toBe(true);
    expect(canEditWaterDay('2026-12-07', TODAY)).toBe(false);
    expect(canEditWaterDay('2026-12-15', TODAY)).toBe(false);
  });
});

describe('"Otra cantidad" (spec 023 AC5)', () => {
  it('offers ml and L to metric users, fl oz first to imperial ones', () => {
    expect(waterAmountUnits('metric')).toEqual(['ml', 'l']);
    expect(waterAmountUnits('imperial')).toEqual(['fl_oz', 'ml']);
  });

  it('converts L and fl oz to whole ml', () => {
    expect(waterAmountToMl(330, 'ml')).toEqual({ ml: 330 });
    expect(waterAmountToMl(0.75, 'l')).toEqual({ ml: 750 });
    expect(waterAmountToMl(16, 'fl_oz')).toEqual({ ml: 473 });
  });

  it('keeps an entry within 10–2000 ml', () => {
    expect(waterAmountToMl(null, 'ml')).toEqual({ error: 'required' });
    expect(waterAmountToMl(0, 'l')).toEqual({ error: 'required' });
    expect(waterAmountToMl(5, 'ml')).toEqual({ error: 'too_small' });
    expect(waterAmountToMl(2.5, 'l')).toEqual({ error: 'too_big' });
    expect(waterAmountToMl(2, 'l')).toEqual({ ml: 2000 });
  });
});

describe('water amounts at the UI edge (spec 023 Units)', () => {
  it('shows litres with one decimal to metric users', () => {
    expect(formatWaterVolume(2400, 'metric', 'es')).toEqual({ value: '2,4', unit: 'l' });
    expect(formatWaterVolume(2000, 'metric', 'es')).toEqual({ value: '2,0', unit: 'l' });
    expect(formatWaterVolume(-300, 'metric', 'en')).toEqual({ value: '0.3', unit: 'l' });
  });

  it('shows US fluid ounces to imperial users', () => {
    expect(formatWaterVolume(2400, 'imperial', 'en')).toEqual({ value: '81', unit: 'fl_oz' });
    expect(formatWaterEntry(250, 'imperial', 'en')).toEqual({ value: '8', unit: 'fl_oz' });
  });

  it('shows an entry in ml to metric users', () => {
    expect(formatWaterEntry(250, 'metric', 'es')).toEqual({ value: '250', unit: 'ml' });
  });
});
