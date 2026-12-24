import { describe, expect, it } from 'vitest';
import { MAIN_SLEEP, mainSleepByDay, type HealthSleepSample } from './sleep';

const TZ = 'Europe/Madrid';
const midnight = { dayStartMinute: 0, timeZone: TZ };

/** A sample between two Madrid wall-clock times (winter, UTC+1). */
const s = (
  start: string,
  end: string,
  stage: HealthSleepSample['stage'] = 'asleep',
): HealthSleepSample => ({
  start: `${start}:00+01:00`,
  end: `${end}:00+01:00`,
  stage,
});

describe('mainSleepByDay (spec 027 AC7)', () => {
  it('sums the asleep stages of a night, not the awake time inside it, on the day it ends', () => {
    const night = [
      s('2026-12-14T23:30', '2026-12-15T02:00'),
      s('2026-12-15T02:00', '2026-12-15T02:20', 'awake'),
      s('2026-12-15T02:20', '2026-12-15T05:00'),
      s('2026-12-15T05:00', '2026-12-15T05:10', 'awake'),
      s('2026-12-15T05:10', '2026-12-15T07:00'),
    ];
    expect(mainSleepByDay(night, midnight)).toEqual([
      { localDate: '2026-12-15', minutes: 150 + 160 + 110, endedAt: '2026-12-15T06:00:00.000Z' },
    ]);
  });

  it('counts overlapping sources once (the iPhone and the watch)', () => {
    const watch = s('2026-12-14T23:30', '2026-12-15T07:00');
    const phone = s('2026-12-15T00:00', '2026-12-15T07:30');
    expect(mainSleepByDay([watch, phone], midnight)[0]?.minutes).toBe(480);
  });

  it('sums the parts of a fragmented night: a long awakening does not cut it (D20)', () => {
    const first = s('2026-12-14T23:00', '2026-12-15T02:00');
    const second = s('2026-12-15T03:45', '2026-12-15T07:30');
    expect(mainSleepByDay([first, second], midnight)).toEqual([
      { localDate: '2026-12-15', minutes: 180 + 225, endedAt: '2026-12-15T06:30:00.000Z' },
    ]);
    const almostThreeHours = s('2026-12-15T04:59', '2026-12-15T07:30');
    expect(mainSleepByDay([first, almostThreeHours], midnight)[0]?.minutes).toBe(180 + 151);
  });

  it('splits where the gap is 3 h or more, and keeps the longest block', () => {
    const early = s('2026-12-14T19:00', '2026-12-14T20:00');
    const night = s('2026-12-14T23:00', '2026-12-15T06:00');
    expect(mainSleepByDay([early, night], midnight)).toEqual([
      { localDate: '2026-12-15', minutes: 420, endedAt: '2026-12-15T05:00:00.000Z' },
    ]);
  });

  it('never adds a nap to the night', () => {
    const night = s('2026-12-14T23:00', '2026-12-15T06:30');
    const nap = s('2026-12-15T15:00', '2026-12-15T16:00');
    expect(mainSleepByDay([night, nap], midnight)).toEqual([
      { localDate: '2026-12-15', minutes: 450, endedAt: '2026-12-15T05:30:00.000Z' },
    ]);
  });

  it('counts in-bed time only where no source recorded asleep samples', () => {
    const inBedOnly = [s('2026-12-14T23:00', '2026-12-15T07:00', 'in_bed')];
    expect(mainSleepByDay(inBedOnly, midnight)[0]?.minutes).toBe(480);

    const withAsleep = [
      s('2026-12-14T22:30', '2026-12-15T07:30', 'in_bed'),
      s('2026-12-14T23:30', '2026-12-15T06:30'),
    ];
    expect(mainSleepByDay(withAsleep, midnight)[0]?.minutes).toBe(420);

    // Reading in bed right before the watch says asleep is not sleep.
    const reading = [
      s('2026-12-14T22:30', '2026-12-14T23:30', 'in_bed'),
      s('2026-12-14T23:30', '2026-12-15T06:30'),
    ];
    expect(mainSleepByDay(reading, midnight)[0]?.minutes).toBe(420);
  });

  it('places a night by the day start of spec 010', () => {
    const shiftSleep = s('2026-12-15T08:00', '2026-12-15T15:00');
    const lateNight = s('2026-12-14T22:00', '2026-12-15T04:30');
    const fiveAm = { dayStartMinute: 300, timeZone: TZ };
    expect(mainSleepByDay([shiftSleep], fiveAm).map((d) => d.localDate)).toEqual(['2026-12-15']);
    expect(mainSleepByDay([lateNight], fiveAm).map((d) => d.localDate)).toEqual(['2026-12-14']);
  });

  it('gives no value for a main sleep under 3 h or over 16 h, never 0', () => {
    expect(MAIN_SLEEP).toEqual({ gapMinutes: 180, minMinutes: 180, maxMinutes: 960 });
    const short = s('2026-12-15T03:00', '2026-12-15T05:59');
    expect(mainSleepByDay([short], midnight)).toEqual([]);
    const exact = s('2026-12-15T03:00', '2026-12-15T06:00');
    expect(mainSleepByDay([exact], midnight)[0]?.minutes).toBe(180);
    const tooLong = s('2026-12-14T06:00', '2026-12-14T22:01');
    expect(mainSleepByDay([tooLong], midnight)).toEqual([]);
    expect(mainSleepByDay([], midnight)).toEqual([]);
  });

  it('ignores samples that end before they start', () => {
    const broken = s('2026-12-15T07:00', '2026-12-14T23:00');
    expect(mainSleepByDay([broken], midnight)).toEqual([]);
  });

  it('returns one value per day, oldest first, whatever the order of the samples', () => {
    const samples = [
      s('2026-12-15T23:00', '2026-12-16T06:00'),
      s('2026-12-14T23:30', '2026-12-15T02:00'),
      s('2026-12-15T02:30', '2026-12-15T07:00'),
      s('2026-12-15T14:00', '2026-12-15T15:00'),
    ];
    const expected = [
      { localDate: '2026-12-15', minutes: 150 + 270, endedAt: '2026-12-15T06:00:00.000Z' },
      { localDate: '2026-12-16', minutes: 420, endedAt: '2026-12-16T05:00:00.000Z' },
    ];
    expect(mainSleepByDay(samples, midnight)).toEqual(expected);
    expect(mainSleepByDay([...samples].reverse(), midnight)).toEqual(expected);
  });
});
