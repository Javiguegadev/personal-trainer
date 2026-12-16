import type { WaterEntry } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { waterDay, waterWeekStart, withWaterEntries, withWaterTargetChange } from './day';

// 2026-12-14 is a Monday; the 7 days run from Tuesday 2026-12-08.
const DATE = '2026-12-14';
const profile = {
  sex: 'female' as const,
  weightKg: 60,
  jobActivity: 'physical' as const,
  plannedActivities: [],
  safetyFlags: [],
  week: { workBlocks: [{ weekday: 1, startMinute: 480, endMinute: 960 }] },
};

const entry = (id: string, localDate: string, ml: number, time = '10:00'): WaterEntry => ({
  id,
  localDate,
  ml,
  drankAt: `${localDate}T${time}:00.000Z`,
  recordedAt: `${localDate}T${time}:00.000Z`,
});

const input = {
  date: DATE,
  today: DATE,
  profile,
  ownTargetMl: null,
  entries: [entry('a', DATE, 250), entry('b', '2026-12-13', 500), entry('old', '2026-12-01', 900)],
  drinks: [
    { mealItemId: 'm1', localDate: DATE, mealType: 'breakfast' as const, label: 'Leche', ml: 200 },
  ],
  days: [
    { localDate: DATE, hotDay: true, recordedAt: `${DATE}T08:00:00.000Z` },
    { localDate: '2026-12-13', hotDay: false, recordedAt: `${DATE}T08:00:00.000Z` },
  ],
  checkins: [],
  logged: [],
  planned: [],
};

describe('waterDay (spec 023 AC1–AC7)', () => {
  const day = waterDay(input);

  it('builds the day: target with its parts, entries, drinks and totals', () => {
    // 1.6 L base + 0.3 L physical job on a Monday work block + 0.5 L hot day.
    expect(day.target).toMatchObject({ source: 'computed', ml: 2400 });
    expect(day.target.parts.map((p) => p.kind)).toEqual(['base', 'job', 'hot_day']);
    expect(day.targetInput).toMatchObject({ physicalWorkDay: true, ownTargetMl: null });
    expect(day.hotDay).toBe(true);
    expect(day.entries.map((e) => e.id)).toEqual(['a']);
    expect(day.foodDrinks).toEqual([
      { mealItemId: 'm1', mealType: 'breakfast', label: 'Leche', ml: 200 },
    ]);
    expect([day.foodLogMl, day.totalMl]).toEqual([200, 450]);
  });

  it('lists the 7 days ending on the date, each with its total and target', () => {
    expect(waterWeekStart(DATE)).toBe('2026-12-08');
    expect(day.week.map((d) => d.localDate)).toEqual([
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
    ]);
    // Sunday: no work block, the chip turned off; Tuesday–Friday have no work block either.
    expect(day.week.at(-2)).toEqual({ localDate: '2026-12-13', totalMl: 500, targetMl: 1600 });
    expect(day.week.at(-1)).toEqual({ localDate: DATE, totalMl: 450, targetMl: 2400 });
  });
});

describe('the optimistic day (AC8, D9)', () => {
  const day = waterDay(input);

  it('follows a new entry and a delete in the totals and the day line', () => {
    const added = withWaterEntries(day, [...day.entries, entry('c', DATE, 500, '07:00')]);
    expect(added.entries.map((e) => e.id)).toEqual(['c', 'a']);
    expect(added.totalMl).toBe(950);
    expect(added.week.at(-1)?.totalMl).toBe(950);
    expect(added.week.at(-2)?.totalMl).toBe(500);
    const removed = withWaterEntries(added, []);
    expect([removed.totalMl, removed.foodLogMl]).toEqual([200, 200]);
  });

  it('recomputes the target when the chip changes', () => {
    const off = withWaterTargetChange(day, { hotDay: false });
    expect(off.hotDay).toBe(false);
    expect(off.target.ml).toBe(1900);
    expect(off.week.at(-1)?.targetMl).toBe(1900);
    expect(off.week.at(-2)?.targetMl).toBe(1600);
  });

  it('applies an own target to the 7 days, and removing it recomputes the day', () => {
    const own = withWaterTargetChange(day, { ownTargetMl: 2000 });
    expect(own.target).toMatchObject({ source: 'custom', ml: 2000, parts: [] });
    expect(own.week.every((d) => d.targetMl === 2000)).toBe(true);
    const back = withWaterTargetChange(own, { ownTargetMl: null });
    expect(back.target).toMatchObject({ source: 'computed', ml: 2400 });
    expect(back.targetInput.ownTargetMl).toBeNull();
  });
});
