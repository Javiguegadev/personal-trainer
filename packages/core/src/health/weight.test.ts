import { describe, expect, it } from 'vitest';
import { dailyWeights } from './weight';

const TZ = 'Europe/Madrid';
const midnight = { dayStartMinute: 0, timeZone: TZ };
const at = (wall: string) => `${wall}:00+01:00`;

describe('dailyWeights (spec 027 AC10)', () => {
  it('keeps the first reading of each local day, oldest day first', () => {
    const readings = [
      { measuredAt: at('2026-12-15T20:00'), kg: 71.4 },
      { measuredAt: at('2026-12-15T07:10'), kg: 70.6 },
      { measuredAt: at('2026-12-14T07:05'), kg: 70.9 },
    ];
    expect(dailyWeights(readings, midnight)).toEqual([
      { localDate: '2026-12-14', weightKg: 70.9, measuredAt: '2026-12-14T06:05:00.000Z' },
      { localDate: '2026-12-15', weightKg: 70.6, measuredAt: '2026-12-15T06:10:00.000Z' },
    ]);
  });

  it('rounds to 0.1 kg, the resolution of a typed weight', () => {
    const [day] = dailyWeights([{ measuredAt: at('2026-12-15T07:00'), kg: 70.6499999 }], midnight);
    expect(day?.weightKg).toBe(70.6);
  });

  it('skips readings outside 30–300 kg and keeps the first valid one', () => {
    const readings = [
      { measuredAt: at('2026-12-15T06:50'), kg: 12.3 },
      { measuredAt: at('2026-12-15T06:55'), kg: 350 },
      { measuredAt: at('2026-12-15T07:00'), kg: 70.2 },
      { measuredAt: at('2026-12-16T07:00'), kg: Number.NaN },
    ];
    expect(dailyWeights(readings, midnight)).toEqual([
      { localDate: '2026-12-15', weightKg: 70.2, measuredAt: '2026-12-15T06:00:00.000Z' },
    ]);
  });

  it('places a reading by the day start of spec 010', () => {
    const readings = [{ measuredAt: at('2026-12-15T02:00'), kg: 70 }];
    const fiveAm = { dayStartMinute: 300, timeZone: TZ };
    expect(dailyWeights(readings, fiveAm)[0]?.localDate).toBe('2026-12-14');
  });
});
