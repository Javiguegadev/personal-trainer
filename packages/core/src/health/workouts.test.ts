import { ACTIVITY_TYPES, ActivityKindForLogSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  HEALTH_CONNECT_EXERCISE_TYPES,
  HEALTHKIT_WORKOUT_TYPES,
  mapHealthWorkout,
  overlapsLoggedWorkout,
  toHealthWorkout,
  type RawHealthWorkout,
} from './workouts';

const TZ = 'Europe/Madrid';
const midnight = { dayStartMinute: 0, timeZone: TZ };

describe('mapHealthWorkout (spec 027 AC13)', () => {
  it('maps running, walking, cycling and swimming to their chips on both platforms', () => {
    expect(mapHealthWorkout('apple_health', 37)).toEqual({
      kind: 'cardio',
      activity: 'running',
      nameKey: null,
    });
    expect(mapHealthWorkout('health_connect', 56)).toEqual(mapHealthWorkout('apple_health', 37));
    expect(mapHealthWorkout('health_connect', 57)?.activity).toBe('running');
    expect(mapHealthWorkout('apple_health', 52)?.activity).toBe('walking');
    expect(mapHealthWorkout('health_connect', 79)?.activity).toBe('walking');
    expect(mapHealthWorkout('apple_health', 13)?.activity).toBe('cycling');
    expect(mapHealthWorkout('health_connect', 9)?.activity).toBe('cycling');
    expect(mapHealthWorkout('apple_health', 46)?.activity).toBe('swimming');
    expect(mapHealthWorkout('health_connect', 74)?.activity).toBe('swimming');
  });

  it('maps football to the football chip as a sport', () => {
    expect(mapHealthWorkout('apple_health', 41)).toEqual({
      kind: 'sport',
      activity: 'football',
      nameKey: null,
    });
    expect(mapHealthWorkout('health_connect', 64)).toEqual(mapHealthWorkout('apple_health', 41));
  });

  it('makes a strength session an "other" activity named "Entrenamiento de fuerza"', () => {
    for (const type of [50, 20]) {
      expect(mapHealthWorkout('apple_health', type)).toEqual({
        kind: 'other',
        activity: 'other',
        nameKey: 'strength',
      });
    }
    for (const type of [70, 81]) {
      expect(mapHealthWorkout('health_connect', type)?.nameKey).toBe('strength');
    }
  });

  it('maps exercise classes to the group class chip', () => {
    expect(mapHealthWorkout('health_connect', 26)).toEqual({
      kind: 'other',
      activity: 'group_class',
      nameKey: null,
    });
    expect(mapHealthWorkout('apple_health', 58)?.activity).toBe('group_class');
  });

  it('keeps a sport without a chip as a sport with its own name', () => {
    expect(mapHealthWorkout('apple_health', 48)).toEqual({
      kind: 'sport',
      activity: 'other',
      nameKey: 'tennis',
    });
    expect(mapHealthWorkout('health_connect', 76)).toEqual(mapHealthWorkout('apple_health', 48));
  });

  it('maps an unknown type to "other", and skips what is not a workout', () => {
    const other = { kind: 'other', activity: 'other', nameKey: null };
    expect(mapHealthWorkout('apple_health', 3000)).toEqual(other);
    expect(mapHealthWorkout('apple_health', 9999)).toEqual(other);
    expect(mapHealthWorkout('health_connect', 0)).toEqual(other);
    expect(mapHealthWorkout('health_connect', 999)).toEqual(other);
    // 29: mind and body (meditation), like Health Connect's guided breathing (D13).
    for (const type of [29, 33, 80, 83, 2998])
      expect(mapHealthWorkout('apple_health', type)).toBeNull();
    expect(mapHealthWorkout('health_connect', 33)).toBeNull();
  });

  it('never guesses padel: neither store has a padel type (Open questions)', () => {
    const tables = [HEALTHKIT_WORKOUT_TYPES, HEALTH_CONNECT_EXERCISE_TYPES];
    for (const table of tables) {
      expect(Object.values(table).some((m) => m?.activity === 'padel')).toBe(false);
    }
  });

  it('only uses activity kinds, and chips whose kind is the same except "other"', () => {
    const tables = [HEALTHKIT_WORKOUT_TYPES, HEALTH_CONNECT_EXERCISE_TYPES];
    for (const table of tables) {
      for (const mapping of Object.values(table)) {
        if (!mapping) continue;
        expect(ActivityKindForLogSchema.safeParse(mapping.kind).success).toBe(true);
        if (mapping.activity !== 'other') {
          expect(ACTIVITY_TYPES[mapping.activity]).toBe(mapping.kind);
        }
      }
    }
  });
});

describe('toHealthWorkout (spec 027 AC13)', () => {
  const raw: RawHealthWorkout = {
    externalId: 'hk-1',
    type: 37,
    startedAt: '2026-12-15T18:00:00+01:00',
    endedAt: '2026-12-15T18:45:00+01:00',
    minutes: null,
    originName: '  Garmin Connect  ',
  };
  const names = (key: string) => (key === 'strength' ? 'Entrenamiento de fuerza' : key);

  it('summarises a store workout for the API', () => {
    expect(toHealthWorkout('apple_health', raw, midnight, names)).toEqual({
      externalId: 'hk-1',
      localDate: '2026-12-15',
      startedAt: '2026-12-15T17:00:00.000Z',
      minutes: 45,
      kind: 'cardio',
      activity: 'running',
      name: null,
      originName: 'Garmin Connect',
    });
  });

  it('uses the duration the store gives (pauses left out) over start and end', () => {
    const paused = { ...raw, minutes: 38.6 };
    expect(toHealthWorkout('apple_health', paused, midnight, names)?.minutes).toBe(39);
  });

  it('names a strength session and places it on the day it started', () => {
    const late = {
      ...raw,
      type: 50,
      startedAt: '2026-12-15T23:30:00+01:00',
      endedAt: '2026-12-16T00:30:00+01:00',
    };
    const workout = toHealthWorkout('apple_health', late, midnight, names);
    expect(workout).toMatchObject({ localDate: '2026-12-15', name: 'Entrenamiento de fuerza' });
  });

  it('skips a workout under 5 min or over 600 min, and a type that is not a workout', () => {
    const short = { ...raw, endedAt: '2026-12-15T18:04:00+01:00' };
    expect(toHealthWorkout('apple_health', short, midnight, names)).toBeNull();
    const long = { ...raw, minutes: 601 };
    expect(toHealthWorkout('apple_health', long, midnight, names)).toBeNull();
    const cooldown = { ...raw, type: 80 };
    expect(toHealthWorkout('apple_health', cooldown, midnight, names)).toBeNull();
  });

  it('cuts the origin to 60 characters and drops an empty one', () => {
    const named = { ...raw, originName: 'x'.repeat(80) };
    expect(toHealthWorkout('apple_health', named, midnight, names)?.originName).toHaveLength(60);
    const blank = { ...raw, originName: '   ' };
    expect(toHealthWorkout('apple_health', blank, midnight, names)?.originName).toBeNull();
  });
});

describe('overlapsLoggedWorkout (spec 027 AC14)', () => {
  const logged = [{ startedAt: '2026-12-15T17:00:00.000Z', minutes: 60 }];

  it('is true when the overlap is at least half of the shorter workout', () => {
    expect(
      overlapsLoggedWorkout({ startedAt: '2026-12-15T17:30:00.000Z', minutes: 60 }, logged),
    ).toBe(true);
    expect(
      overlapsLoggedWorkout({ startedAt: '2026-12-15T17:20:00.000Z', minutes: 10 }, logged),
    ).toBe(true);
  });

  it('is false below half, or with no overlap', () => {
    expect(
      overlapsLoggedWorkout({ startedAt: '2026-12-15T17:31:00.000Z', minutes: 60 }, logged),
    ).toBe(false);
    expect(
      overlapsLoggedWorkout({ startedAt: '2026-12-15T19:00:00.000Z', minutes: 30 }, logged),
    ).toBe(false);
    expect(overlapsLoggedWorkout({ startedAt: '2026-12-15T17:00:00.000Z', minutes: 30 }, [])).toBe(
      false,
    );
  });
});
