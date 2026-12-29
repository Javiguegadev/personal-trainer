import {
  HEALTH_IMPORT_LIMITS,
  WORKOUT_LIMITS,
  type ActivityKindForLog,
  type ActivityType,
  type HealthPlatform,
  type HealthWorkout,
} from '@pt/contracts';
import { localToday } from '../dates';
import { workoutMetrics, type RawWorkoutMetrics } from './heart';
import type { HealthDayClock } from './sleep';

/**
 * Workouts of Apple Health and Health Connect as activities of spec 009 AC16 (spec 027 AC13). The
 * stores hold no exercises or sets, so a strength session is an activity too.
 */

/** A name for a type no chip says; the app translates it (`health.workoutNames.<key>`). */
export type HealthWorkoutNameKey =
  | 'strength'
  | 'core'
  | 'cross_training'
  | 'hiit'
  | 'cardio'
  | 'elliptical'
  | 'rowing'
  | 'stairs'
  | 'jump_rope'
  | 'hiking'
  | 'snowshoeing'
  | 'hand_cycling'
  | 'wheelchair'
  | 'triathlon'
  | 'tennis'
  | 'squash'
  | 'racquetball'
  | 'badminton'
  | 'pickleball'
  | 'table_tennis'
  | 'basketball'
  | 'volleyball'
  | 'handball'
  | 'rugby'
  | 'american_football'
  | 'australian_football'
  | 'baseball'
  | 'softball'
  | 'cricket'
  | 'hockey'
  | 'lacrosse'
  | 'water_polo'
  | 'disc_sports'
  | 'golf'
  | 'martial_arts'
  | 'boxing'
  | 'kickboxing'
  | 'wrestling'
  | 'fencing'
  | 'climbing'
  | 'gymnastics'
  | 'skiing'
  | 'snowboarding'
  | 'skating'
  | 'surfing'
  | 'paddling'
  | 'sailing'
  | 'water_sports'
  | 'diving'
  | 'bowling'
  | 'archery'
  | 'equestrian'
  | 'curling'
  | 'yoga'
  | 'pilates'
  | 'tai_chi'
  | 'track_and_field'
  | 'flexibility'
  | 'dance'
  | 'barre'
  | 'step'
  | 'boot_camp'
  | 'water_fitness';

export interface HealthWorkoutMapping {
  kind: ActivityKindForLog;
  /** Always a chip: `other` when none fits (the name then says what it was). */
  activity: ActivityType;
  nameKey: HealthWorkoutNameKey | null;
}

/** A type in the table, or null: not a workout (recovery, cool-down, a rest or a breathing session). */
type Table = Readonly<Record<number, HealthWorkoutMapping | null>>;

const m = (
  kind: ActivityKindForLog,
  activity: ActivityType,
  nameKey: HealthWorkoutNameKey | null = null,
): HealthWorkoutMapping => ({ kind, activity, nameKey });

const sport = (nameKey: HealthWorkoutNameKey) => m('sport', 'other', nameKey);
const cardio = (nameKey: HealthWorkoutNameKey) => m('cardio', 'other', nameKey);
const other = (nameKey: HealthWorkoutNameKey | null) => m('other', 'other', nameKey);
const strength = other('strength');
const groupClass = (nameKey: HealthWorkoutNameKey | null = null) =>
  m('other', 'group_class', nameKey);

/** `HKWorkoutActivityType` raw values (`WorkoutActivityType` of @kingstinct/react-native-healthkit). */
export const HEALTHKIT_WORKOUT_TYPES: Table = {
  1: sport('american_football'),
  2: sport('archery'),
  3: sport('australian_football'),
  4: sport('badminton'),
  5: sport('baseball'),
  6: sport('basketball'),
  7: sport('bowling'),
  8: sport('boxing'),
  9: sport('climbing'),
  10: sport('cricket'),
  11: other('cross_training'),
  12: sport('curling'),
  13: m('cardio', 'cycling'),
  14: other('dance'),
  15: other('dance'),
  16: cardio('elliptical'),
  17: sport('equestrian'),
  18: sport('fencing'),
  19: other(null),
  20: strength,
  21: sport('golf'),
  22: sport('gymnastics'),
  23: sport('handball'),
  24: m('cardio', 'walking', 'hiking'),
  25: sport('hockey'),
  26: other(null),
  27: sport('lacrosse'),
  28: sport('martial_arts'),
  // Mind and body (meditation, mindful cool-downs): not a workout, like guided breathing (D13)
  29: null,
  30: cardio('cardio'),
  31: sport('paddling'),
  32: other(null),
  33: null,
  34: sport('racquetball'),
  35: cardio('rowing'),
  36: sport('rugby'),
  37: m('cardio', 'running'),
  38: sport('sailing'),
  39: sport('skating'),
  40: sport('skiing'),
  41: m('sport', 'football'),
  42: sport('softball'),
  43: sport('squash'),
  44: cardio('stairs'),
  45: sport('surfing'),
  46: m('cardio', 'swimming'),
  47: sport('table_tennis'),
  48: sport('tennis'),
  49: sport('track_and_field'),
  50: strength,
  51: sport('volleyball'),
  52: m('cardio', 'walking'),
  53: groupClass('water_fitness'),
  54: sport('water_polo'),
  55: sport('water_sports'),
  56: sport('wrestling'),
  57: other('yoga'),
  58: groupClass('barre'),
  59: other('core'),
  60: cardio('skiing'),
  61: sport('skiing'),
  62: other('flexibility'),
  63: cardio('hiit'),
  64: cardio('jump_rope'),
  65: sport('kickboxing'),
  66: other('pilates'),
  67: sport('snowboarding'),
  68: cardio('stairs'),
  69: groupClass('step'),
  70: cardio('wheelchair'),
  71: cardio('wheelchair'),
  72: other('tai_chi'),
  73: cardio('cardio'),
  74: m('cardio', 'cycling', 'hand_cycling'),
  75: sport('disc_sports'),
  76: other(null),
  77: groupClass('dance'),
  78: other('dance'),
  79: sport('pickleball'),
  80: null,
  82: cardio('triathlon'),
  83: null,
  84: other('diving'),
  2998: null,
  3000: other(null),
};

/** `ExerciseSessionRecord` exercise types (`ExerciseType` of react-native-health-connect). */
export const HEALTH_CONNECT_EXERCISE_TYPES: Table = {
  0: other(null),
  1: strength,
  2: sport('badminton'),
  3: strength,
  4: sport('baseball'),
  5: sport('basketball'),
  6: strength,
  7: strength,
  8: m('cardio', 'cycling'),
  9: m('cardio', 'cycling'),
  10: groupClass('boot_camp'),
  11: sport('boxing'),
  12: cardio('hiit'),
  13: strength,
  14: sport('cricket'),
  15: strength,
  16: other('dance'),
  17: strength,
  18: strength,
  19: strength,
  20: strength,
  21: strength,
  22: strength,
  23: strength,
  24: strength,
  25: cardio('elliptical'),
  26: groupClass(),
  27: sport('fencing'),
  28: sport('american_football'),
  29: sport('australian_football'),
  30: strength,
  31: sport('disc_sports'),
  32: sport('golf'),
  33: null,
  34: sport('gymnastics'),
  35: sport('handball'),
  36: cardio('hiit'),
  37: m('cardio', 'walking', 'hiking'),
  38: sport('hockey'),
  39: sport('skating'),
  40: cardio('hiit'),
  41: cardio('jump_rope'),
  42: strength,
  43: strength,
  44: sport('martial_arts'),
  46: sport('paddling'),
  47: other(null),
  48: other('pilates'),
  49: strength,
  50: sport('racquetball'),
  51: sport('climbing'),
  52: sport('hockey'),
  53: cardio('rowing'),
  54: cardio('rowing'),
  55: sport('rugby'),
  56: m('cardio', 'running'),
  57: m('cardio', 'running'),
  58: sport('sailing'),
  59: other('diving'),
  60: sport('skating'),
  61: sport('skiing'),
  62: sport('snowboarding'),
  63: m('cardio', 'walking', 'snowshoeing'),
  64: m('sport', 'football'),
  65: sport('softball'),
  66: sport('squash'),
  67: strength,
  68: cardio('stairs'),
  69: cardio('stairs'),
  70: strength,
  71: other('flexibility'),
  72: sport('surfing'),
  73: m('cardio', 'swimming'),
  74: m('cardio', 'swimming'),
  75: sport('table_tennis'),
  76: sport('tennis'),
  77: strength,
  78: sport('volleyball'),
  79: m('cardio', 'walking'),
  80: sport('water_polo'),
  81: strength,
  82: cardio('wheelchair'),
  83: other('yoga'),
};

const UNKNOWN = other(null);

/**
 * The kind, chip and name of a store's workout type (spec 027 AC13). An unknown type is `other`; null
 * means it is not a workout and is not imported.
 */
export function mapHealthWorkout(
  platform: HealthPlatform,
  type: number,
): HealthWorkoutMapping | null {
  const table =
    platform === 'apple_health' ? HEALTHKIT_WORKOUT_TYPES : HEALTH_CONNECT_EXERCISE_TYPES;
  return type in table ? table[type]! : UNKNOWN;
}

/** A workout as the store gives it, before the summary sent to the API. */
export interface RawHealthWorkout {
  /** Its id in the store (HealthKit uuid, Health Connect record id). */
  externalId: string;
  type: number;
  startedAt: string;
  endedAt: string;
  /** The duration the store reports (pauses left out), when it gives one. */
  minutes: number | null;
  /** The app that recorded it, when the store names one. */
  originName: string | null;
  /** Its distance and heart rate, when this sync read them (spec 040 AC10). */
  metrics?: RawWorkoutMetrics;
}

/**
 * The summary of one store workout for `POST /me/health/import`, or null when it is not imported: not
 * a workout, or under 5 or over 600 minutes. It belongs to the day it started on (spec 010 AC6).
 */
export function toHealthWorkout(
  platform: HealthPlatform,
  raw: RawHealthWorkout,
  clock: HealthDayClock,
  nameOf: (key: HealthWorkoutNameKey) => string,
  /** The estimated maximum of the zones; null without zones (spec 040 AC11). */
  maxHr: number | null = null,
): HealthWorkout | null {
  const mapping = mapHealthWorkout(platform, raw.type);
  if (!mapping) return null;
  const start = Date.parse(raw.startedAt);
  const end = Date.parse(raw.endedAt);
  if (!Number.isFinite(start)) return null;
  const minutes = Math.round(raw.minutes ?? (end - start) / 60_000);
  if (
    !Number.isFinite(minutes) ||
    minutes < HEALTH_IMPORT_LIMITS.workoutMinutesMin ||
    minutes > HEALTH_IMPORT_LIMITS.workoutMinutesMax
  ) {
    return null;
  }
  const origin = raw.originName?.trim().slice(0, HEALTH_IMPORT_LIMITS.originNameMax).trim() ?? '';
  const name = mapping.nameKey ? nameOf(mapping.nameKey).slice(0, WORKOUT_LIMITS.nameMax) : null;
  const metrics = raw.metrics
    ? workoutMetrics(
        raw.metrics,
        { startedAt: raw.startedAt, endedAt: raw.endedAt, minutes },
        maxHr,
      )
    : null;
  return {
    externalId: raw.externalId,
    localDate: localToday(new Date(start), clock.dayStartMinute, clock.timeZone),
    startedAt: new Date(start).toISOString(),
    minutes,
    kind: mapping.kind,
    activity: mapping.activity,
    name,
    originName: origin === '' ? null : origin,
    ...(metrics ? { metrics } : {}),
  };
}

const MINUTE_MS = 60_000;

/** The minutes two workouts share. */
export function overlapMinutes(
  a: { startedAt: string; minutes: number },
  b: { startedAt: string; minutes: number },
): number {
  const aStart = Date.parse(a.startedAt);
  const bStart = Date.parse(b.startedAt);
  const aEnd = aStart + a.minutes * MINUTE_MS;
  const bEnd = bStart + b.minutes * MINUTE_MS;
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart)) / MINUTE_MS;
}

/** At least half of the shorter of the two workouts overlaps the other (spec 027 AC14). */
export function workoutsOverlap(
  a: { startedAt: string; minutes: number },
  b: { startedAt: string; minutes: number },
): boolean {
  const overlap = overlapMinutes(a, b);
  return overlap > 0 && overlap >= Math.min(a.minutes, b.minutes) * 0.5;
}

/** Whether an imported workout is one of the user's logged workouts already (spec 027 AC14). */
export function overlapsLoggedWorkout(
  imported: { startedAt: string; minutes: number },
  logged: readonly { startedAt: string; minutes: number }[],
): boolean {
  return logged.some((workout) => workoutsOverlap(imported, workout));
}
