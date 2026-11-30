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
 * Where the user stands (AC2): null without the flag. The windows count from the latest raise, with the
 * server's clock; the undo is closed for good once one was used. A flag without any recorded raise
 * (from before spec 017) can be lifted at once.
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
  const undoUsed = mine.some((e) => e.action === 'lifted' && e.source === 'undo');
  const undoEnd = raised + SOFT_STOP_RULES.undoHours * HOUR_MS;
  const liftStart = raised + SOFT_STOP_RULES.liftDays * 24 * HOUR_MS;
  const time = now.getTime();
  return {
    raisedAt: new Date(raised).toISOString(),
    undoUntil: !undoUsed && time < undoEnd ? new Date(undoEnd).toISOString() : null,
    liftFrom: time < liftStart ? new Date(liftStart).toISOString() : null,
  };
}

/** Whether that path is open now (AC7); `status` is `softStopStatus` at the same time. */
export function canLiftSoftStop(status: SoftStopStatus | null, kind: SoftStopLiftKind): boolean {
  if (status === null) return false;
  return kind === 'undo' ? status.undoUntil !== null : status.liftFrom === null;
}

/** What the profile becomes when `ed_soft_stop` is lifted (AC6). */
export interface EdSoftStopLift {
  /** The goal applied after the safety rules. */
  goal: Goal;
  /** A loss asked before becomes maintenance: the deficit returns only if the user asks again. */
  requestedGoal: Goal;
  safetyFlags: SafetyFlag[];
  /** Absent: the targets row stays. Otherwise it is closed and these are inserted (null = none). */
  targets?: Targets | null;
}

/**
 * The stored profile without `ed_soft_stop` (AC6, AC8), evaluated again as a profile save does, the
 * counterpart of `profileWithEdSoftStop`. The numbers come back; the deficit does not: a requested loss
 * becomes maintenance until the user chooses "Perder peso" again in "Tus datos". Every other flag stays
 * as the rules give it. Null when the flag is not set.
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
  const { jobActivity } = profile;
  const evaluation =
    jobActivity === null
      ? null
      : evaluateStoredProfile(
          { ...profile, jobActivity, safetyFlags, requestedGoal },
          profile.weightKg,
          today,
          weights,
        );
  if (evaluation === null || evaluation.kind !== 'ok') {
    return { goal: requestedGoal, requestedGoal, safetyFlags, targets: null };
  }
  return {
    goal: evaluation.safety.appliedGoal,
    requestedGoal,
    safetyFlags: evaluation.flags,
    ...(sameTargets(targets, evaluation.targets) ? {} : { targets: evaluation.targets }),
  };
}
