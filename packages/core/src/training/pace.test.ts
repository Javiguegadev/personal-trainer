import { describe, expect, it } from 'vitest';
import { formatPace, paceOf } from './pace';

const watch = { importPlatform: 'apple_health' as const };
const run = (minutes: number) => ({ ...watch, activity: 'running' as const, minutes });
const ride = (minutes: number) => ({ ...watch, activity: 'cycling' as const, minutes });

describe('paceOf (spec 042 AC13)', () => {
  it('gives minutes per km for a run and a walk, or per mile in imperial units', () => {
    expect(formatPace(paceOf(run(48), 8012, 'metric')!, 'es')).toBe('5:59 min/km');
    expect(formatPace(paceOf(run(48), 8012, 'imperial')!, 'en')).toBe('9:38 min/mi');
    expect(paceOf({ ...watch, activity: 'walking', minutes: 60 }, 5000, 'metric')).toEqual({
      kind: 'pace',
      secondsPerUnit: 720,
      unit: 'km',
    });
  });

  it('never writes 60 seconds', () => {
    // 5 min 59.6 s per km.
    expect(formatPace(paceOf(run(60), 10011, 'metric')!, 'es')).toBe('6:00 min/km');
  });

  it('gives the speed of a ride', () => {
    expect(formatPace(paceOf(ride(75), 30_400, 'metric')!, 'es')).toBe('24,3 km/h');
    expect(formatPace(paceOf(ride(75), 30_400, 'imperial')!, 'en')).toBe('15.1 mph');
  });

  it('has none for other activities, without a distance or with too little of it', () => {
    expect(paceOf({ ...watch, activity: 'swimming', minutes: 40 }, 1500, 'metric')).toBeNull();
    expect(paceOf({ ...watch, activity: null, minutes: 40 }, 1500, 'metric')).toBeNull();
    expect(paceOf(run(30), null, 'metric')).toBeNull();
    expect(paceOf(run(30), 499, 'metric')).toBeNull();
    expect(paceOf(run(9), 1800, 'metric')).toBeNull();
  });

  it('has none for a workout the user logged: its minutes are not the ones of the distance', () => {
    expect(paceOf({ ...run(60), importPlatform: null }, 6000, 'metric')).toBeNull();
  });

  it('shows nothing for a pace nobody has: the distance is wrong', () => {
    expect(paceOf(run(10), 6000, 'metric')).toBeNull();
    expect(paceOf(run(60), 1900, 'metric')).toBeNull();
    expect(paceOf(ride(60), 81_000, 'metric')).toBeNull();
    expect(paceOf(ride(60), 2900, 'metric')).toBeNull();
  });
});
