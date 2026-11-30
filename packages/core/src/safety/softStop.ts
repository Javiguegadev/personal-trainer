import type {
  Goal,
  Profile,
  SafetyEvent,
  SafetyFlag,
  SoftStopLiftKind,
  SoftStopStatus,
  Targets,
} from '@pt/contracts';
import { evaluateStoredProfile, sameTargets } from '../profile/evaluate';
import type { WeightPoint } from '../weight/trend';

/**
 * The way out of the numbers-hidden mode (spec 017). Provisional until the professional review: the
 * quick undo of a misread sentence and the wait before the user can lift it by themselves.
 */
export const SOFT_STOP_RULES = {
  /** "No me refería a eso" stays open this long after the raise, once per account. */
  undoHours: 24,
  /** "Volver a ver las cifras" opens this long after the latest raise. */
  liftDays: 7,
} as const;

const HOUR_MS = 3_600_000;

/**
 * No quick undo with these (domain review 2026-11-30, NICE NG69): a signal from a minor or with a low
 * BMI, or a target under it, is unlikely to be a misread figure of speech; the 7-day path stays.
 */
const NO_UNDO_FLAGS: readonly SafetyFlag[] = ['teen_limited', 'low_bmi', 'low_target_bmi'];

/**
 * Where the user stands (AC2): null without the flag. The windows count from the latest raise, with the
 * server's clock. The undo exists only for the account's first raise, never after any lift, and never
 * for a minor or a low BMI. A flag without any recorded raise (from before spec 017) can be lifted at
 * once.
 */
export function softStopStatus(
  events: readonly SafetyEvent[],
  flags: readonly SafetyFlag[],
  now: Date,
): SoftStopStatus | null {
  if (!flags.includes('ed_soft_stop')) return null;
  const mine = events.filter((e) => e.flag === 'ed_soft_stop');
  const raises = mine
    .filter((e) => e.action === 'raised')
    .map((e) => Date.parse(e.createdAt))
    .sort((a, b) => a - b);
  const raised = raises.at(-1);
  if (raised === undefined) return { raisedAt: null, undoUntil: null, liftFrom: null };
  const undoAllowed =
    raises.length === 1 &&
    !mine.some((e) => e.action === 'lifted') &&
    !flags.some((flag) => NO_UNDO_FLAGS.includes(flag));
  const undoEnd = raised + SOFT_STOP_RULES.undoHours * HOUR_MS;
  const liftStart = raised + SOFT_STOP_RULES.liftDays * 24 * HOUR_MS;
  const time = now.getTime();
  return {
    raisedAt: new Date(raised).toISOString(),
    undoUntil: undoAllowed && time < undoEnd ? new Date(undoEnd).toISOString() : null,
    liftFrom: time < liftStart ? new Date(liftStart).toISOString() : null,
  };
}

/** Whether that path is open now (AC7); `status` is `softStopStatus` at the same time. */
export function canLiftSoftStop(status: SoftStopStatus | null, kind: SoftStopLiftKind): boolean {
  if (status === null) return false;
  return kind === 'undo' ? status.undoUntil !== null : status.liftFrom === null;
}

/** What the app offers now (AC3, AC4). */
export interface SoftStopPaths {
  /** "No me refería a eso". */
  undo: boolean;
  /** "Volver a ver las cifras". */
  lift: boolean;
  /** When the lift opens ("Desde el {fecha}…"); null when it is open. */
  liftFrom: string | null;
}

/**
 * The paths open at `now` (the device's clock), from the status `/me` gave when it was read: the
 * windows keep moving after that read, so a screen left open closes the undo at its end and opens the
 * lift at 7 days. The server checks again with its own clock (AC7). Null without the flag.
 */
export function softStopPaths(status: SoftStopStatus | null, now: Date): SoftStopPaths | null {
  if (status === null) return null;
  const time = now.getTime();
  const undo = status.undoUntil !== null && time < Date.parse(status.undoUntil);
  const lift = status.liftFrom === null || time >= Date.parse(status.liftFrom);
  return { undo, lift, liftFrom: lift ? null : status.liftFrom };
}

/** What the profile becomes when `ed_soft_stop` is lifted (AC6). */
export interface EdSoftStopLift {
  /** The goal applied after the safety rules. */
  goal: Goal;
  /** A loss asked before becomes maintenance: the deficit returns only if the user asks again. */
  requestedGoal: Goal;
  /**
   * Present when a negative calibration of the weekly reviews is reset to 0 (domain review): the soft
   * stop did not apply it, and applying it now would be a deficit on the way out.
   */
  energyCalibrationKcal?: number;
  safetyFlags: SafetyFlag[];
  /** Absent: the targets row stays. Otherwise it is closed and these are inserted (null = none). */
  targets?: Targets | null;
}

/**
 * The stored profile without `ed_soft_stop` (AC6, AC8), evaluated again as a profile save does, the
 * counterpart of `profileWithEdSoftStop`. The numbers come back; the deficit does not: a requested loss
 * becomes maintenance until the user chooses "Perder peso" again, and a negative calibration (not
 * applied during the soft stop) goes back to 0. Every other flag stays as the rules give it. Null when
 * the flag is not set.
 */
export function profileWithoutEdSoftStop(
  profile: Profile,
  targets: Targets | null,
  today: string,
  weights: readonly WeightPoint[],
): EdSoftStopLift | null {
  if (!profile.safetyFlags.includes('ed_soft_stop')) return null;
  const safetyFlags = profile.safetyFlags.filter((flag) => flag !== 'ed_soft_stop');
  const requestedGoal: Goal = profile.requestedGoal === 'lose' ? 'maintain' : profile.requestedGoal;
  const stored = profile.energyCalibrationKcal ?? 0;
  const calibration = stored < 0 ? { energyCalibrationKcal: 0 } : {};
  const { jobActivity } = profile;
  const evaluation =
    jobActivity === null
      ? null
      : evaluateStoredProfile(
          { ...profile, jobActivity, safetyFlags, requestedGoal, ...calibration },
          profile.weightKg,
          today,
          weights,
        );
  if (evaluation === null || evaluation.kind !== 'ok') {
    return { goal: requestedGoal, requestedGoal, safetyFlags, ...calibration, targets: null };
  }
  return {
    goal: evaluation.safety.appliedGoal,
    requestedGoal,
    safetyFlags: evaluation.flags,
    ...calibration,
    ...(sameTargets(targets, evaluation.targets) ? {} : { targets: evaluation.targets }),
  };
}
