import {
  WATER_FORMULA,
  WATER_LIMITS,
  type ActivityKind,
  type Intensity,
  type PlannedActivity,
  type PlannedWorkout,
  type Profile,
  type SafetyFlag,
  type WaterNoTargetReason,
  type WaterTarget,
  type WaterTargetInput,
  type WaterTargetPart,
  type WaterTrainingItem,
  type Workout,
  type WorkoutKind,
} from '@pt/contracts';
import { dayWorkBlock, type ShiftCheckin } from '../week/day';
import type { TypicalWeek } from '../week/typical';

/**
 * The daily water target, formula `water-v1` (spec 023 AC1–AC3). Deterministic and explained: the
 * target is the sum of parts, each shown to the user, rounded to 0.1 L and bounded to 1.2–4.5 L.
 */

/** The profile activity kind a logged or planned session reads its intensity from (D1). */
const PROFILE_KIND: Record<WorkoutKind, ActivityKind> = {
  gym: 'strength',
  sport: 'sport',
  cardio: 'cardio',
  other: 'other',
};

/** A session RPE (1–10) to its intensity: 1–4 light, 5–6 moderate, 7–10 hard (D1). */
export function intensityOfRpe(rpe: number): Intensity {
  if (rpe <= WATER_FORMULA.rpeLightMax) return 'light';
  if (rpe <= WATER_FORMULA.rpeModerateMax) return 'moderate';
  return 'hard';
}

function profileActivity(
  activities: readonly PlannedActivity[],
  kind: WorkoutKind,
): PlannedActivity | undefined {
  return activities.find((a) => a.kind === PROFILE_KIND[kind]);
}

export type WaterLoggedSession = Pick<Workout, 'localDate' | 'kind' | 'minutes' | 'sessionRpe'>;
export type WaterPlannedSession = Pick<PlannedWorkout, 'localDate' | 'kind' | 'minutes'>;

/**
 * The sessions and activities of a day as the formula reads them (AC2): the logged ones, and the planned
 * ones (spec 013) of a kind the day has nothing logged of, so a session never counts twice and an
 * imported walk does not hide tonight's football (spec 027 D19). On a past day only the logged ones
 * count: a plan not done was not trained (D5).
 */
export function waterTrainingItems(input: {
  date: string;
  today: string;
  logged: readonly WaterLoggedSession[];
  planned: readonly WaterPlannedSession[];
  activities: readonly PlannedActivity[];
}): WaterTrainingItem[] {
  const logged = input.logged.filter((w) => w.localDate === input.date);
  const done = logged.map((w) => ({
    minutes: w.minutes,
    intensity:
      w.sessionRpe !== null
        ? intensityOfRpe(w.sessionRpe)
        : (profileActivity(input.activities, w.kind)?.intensity ?? 'moderate'),
  }));
  if (input.date < input.today) return done;
  const loggedKinds = new Set(logged.map((w) => w.kind));
  const planned = input.planned
    .filter((p) => p.localDate === input.date && !loggedKinds.has(p.kind))
    .map((p) => {
      const activity = profileActivity(input.activities, p.kind);
      return {
        minutes: p.minutes ?? activity?.minutesPerSession ?? WATER_FORMULA.defaultSessionMinutes,
        intensity: activity?.intensity ?? 'moderate',
      };
    });
  return [...done, ...planned];
}

/** Why the user gets no computed target (AC3); `pregnancy` first, its line names the midwife. */
export function waterNoTargetReason(flags: readonly SafetyFlag[]): WaterNoTargetReason | null {
  if (flags.includes('pregnancy')) return 'pregnancy';
  if (flags.includes('medical_condition')) return 'medical_condition';
  return null;
}

/**
 * The formula's input for a day, without the hot day (D9). The physical job counts on a work day: a
 * block of the typical week, or a working shift told in that day's check-in (spec 011).
 */
export function waterTargetInput(input: {
  profile: Pick<Profile, 'sex' | 'weightKg' | 'jobActivity' | 'plannedActivities' | 'safetyFlags'>;
  week: Pick<TypicalWeek, 'workBlocks'>;
  checkin: ShiftCheckin | null;
  ownTargetMl: number | null;
  date: string;
  today: string;
  logged: readonly WaterLoggedSession[];
  planned: readonly WaterPlannedSession[];
}): WaterTargetInput {
  const { profile } = input;
  return {
    sex: profile.sex,
    weightKg: profile.weightKg,
    training: waterTrainingItems({
      date: input.date,
      today: input.today,
      logged: input.logged,
      planned: input.planned,
      activities: profile.plannedActivities,
    }),
    physicalWorkDay:
      profile.jobActivity === 'physical' &&
      dayWorkBlock(input.week, input.checkin, input.date) !== null,
    ownTargetMl: input.ownTargetMl,
    noTargetReason: waterNoTargetReason(profile.safetyFlags),
  };
}

const step = (ml: number) => Math.round(ml / WATER_LIMITS.stepMl) * WATER_LIMITS.stepMl;

/** The intensity of the training part: the sessions' one, or null when they differ. */
function sharedIntensity(items: readonly WaterTrainingItem[]): Intensity | null {
  const first = items[0]?.intensity ?? null;
  return items.every((i) => i.intensity === first) ? first : null;
}

/**
 * The target of a day (AC1–AC4). The user's own target wins (`custom`, no parts); with `pregnancy` or
 * `medical_condition` and no own target there is no number (`none`). Otherwise the parts: the base by
 * sex and weight, the training (at most 1.5 L), the physical job on a work day and the hot day. The sum
 * is rounded to 0.1 L and bounded to 1.2–4.5 L; each part is shown to 0.1 L, the base takes the
 * rounding difference and the part above 4.5 L shows as `cap` (D3), so the parts add up to the target.
 */
export function waterTarget(input: WaterTargetInput, hotDay: boolean): WaterTarget {
  const formulaVersion = WATER_FORMULA.version;
  if (input.ownTargetMl !== null) {
    return {
      source: 'custom',
      ml: input.ownTargetMl,
      parts: [],
      noTargetReason: null,
      formulaVersion,
    };
  }
  if (input.noTargetReason !== null) {
    return {
      source: 'none',
      ml: null,
      parts: [],
      noTargetReason: input.noTargetReason,
      formulaVersion,
    };
  }

  const factor = Math.min(
    WATER_FORMULA.weightFactorMax,
    Math.max(WATER_FORMULA.weightFactorMin, input.weightKg / WATER_FORMULA.referenceKg[input.sex]),
  );
  const base = WATER_FORMULA.baseMl[input.sex] * factor;
  const minutes = input.training.reduce((sum, item) => sum + item.minutes, 0);
  const training = Math.min(
    WATER_FORMULA.trainingMaxMl,
    input.training.reduce(
      (sum, item) => sum + (item.minutes / 60) * WATER_FORMULA.trainingMlPerHour[item.intensity],
      0,
    ),
  );
  const job = input.physicalWorkDay ? WATER_FORMULA.physicalJobMl : 0;
  const hot = hotDay ? WATER_FORMULA.hotDayMl : 0;

  const rounded = step(base + training + job + hot);
  const total = Math.min(WATER_LIMITS.targetMaxMl, Math.max(WATER_LIMITS.targetMinMl, rounded));
  const extras: WaterTargetPart[] = [];
  const trainingMl = step(training);
  if (minutes > 0 && trainingMl > 0) {
    extras.push({
      kind: 'training',
      ml: trainingMl,
      minutes,
      intensity: sharedIntensity(input.training),
    });
  }
  if (job > 0) extras.push({ kind: 'job', ml: job });
  if (hot > 0) extras.push({ kind: 'hot_day', ml: hot });
  // The cap only lowers: no base reaches below 1.2 L, and if one did the base would take it.
  const cap = Math.min(0, total - rounded);
  if (cap < 0) extras.push({ kind: 'cap', ml: cap });
  const baseMl = total - extras.reduce((sum, part) => sum + part.ml, 0);
  return {
    source: 'computed',
    ml: total,
    parts: [{ kind: 'base', ml: baseMl }, ...extras],
    noTargetReason: null,
    formulaVersion,
  };
}
