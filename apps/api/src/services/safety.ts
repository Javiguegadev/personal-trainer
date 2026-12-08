import type { MeResponse, SoftStopLiftRequest, WeightEntry } from '@pt/contracts';
import {
  addDays,
  canLiftSoftStop,
  profileWithEdSoftStop,
  profileWithoutEdSoftStop,
  softStopStatus,
  WEIGHT_TREND_RULES,
} from '@pt/core';
import type { Deps } from '../deps';
import { toMeResponse } from './profile';

export type LiftSoftStopResult = MeResponse | 'no_profile' | 'locked';

/**
 * `POST /me/safety/soft-stop/lift` (spec 017 AC6, AC7): inside the profile's transaction, with the
 * server's clock, checks that the path is open (the undo within 24 hours and once per account, the lift
 * from 7 days), removes `ed_soft_stop` and evaluates the profile again as a save does (a requested loss
 * becomes maintenance), and records the lift. Locked: nothing changes.
 */
export async function liftSoftStop(
  deps: Deps,
  userId: string,
  request: SoftStopLiftRequest,
): Promise<LiftSoftStopResult> {
  const now = deps.now();
  // The weights of the low-BMI recovery rule, as the other profile evaluations read them.
  const weights = await deps.store.listWeights(
    userId,
    addDays(request.today, -(2 * WEIGHT_TREND_RULES.windowDays - 1)),
    request.today,
  );
  let locked = false;
  const lifted = await deps.store.updateSafety(
    userId,
    (state) => {
      const status = softStopStatus(state.events, state.profile.safetyFlags, now);
      const change = canLiftSoftStop(status, request.kind)
        ? profileWithoutEdSoftStop(state.profile, state.targets, request.today, weights)
        : null;
      if (!change) {
        locked = true;
        return null;
      }
      const { targets, ...profile } = change;
      return {
        profile,
        ...('targets' in change ? { targets } : {}),
        event: { action: 'lifted', source: request.kind === 'undo' ? 'undo' : 'user' },
      };
    },
    now,
  );
  if (!lifted) return locked ? 'locked' : 'no_profile';
  return toMeResponse(userId, await deps.store.getMe(userId), deps.now());
}

/**
 * Records an eating-disorder or self-harm signal (spec 015 AC11): sets the sticky `ed_soft_stop` and
 * recomputes the targets the first time; every signal is recorded, also while the flag is set (spec 017
 * AC1: it restarts the windows and closes the undo). A voice command's signal (spec 021 AC23) is
 * recorded with the source `assistant`: the same term lists and rules. Whether anything changed.
 */
export async function raiseEdSoftStop(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  today: string,
  weights: readonly WeightEntry[],
): Promise<boolean> {
  return deps.store.updateSafety(
    userId,
    (state) => {
      const change = profileWithEdSoftStop(state.profile, state.targets, today, weights);
      return {
        profile: change && { goal: change.goal, safetyFlags: change.safetyFlags },
        ...(change && change.targets !== undefined ? { targets: change.targets } : {}),
        event: { action: 'raised', source: 'assistant' },
      };
    },
    deps.now(),
  );
}
