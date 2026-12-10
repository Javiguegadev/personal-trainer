import {
  PLAN_LIMITS,
  PRO_LIMITS,
  TARGET_OVERRIDE_FORMULA,
  type ApiErrorCode,
  type PlanDelete,
  type PlannedMealItem,
  type PlannedWorkout,
  type Profile,
  type ProposalContent,
  type ProposalKind,
  type ProposalPayload,
  type ProposalStatus,
  type ProposedTargets,
  type ProScope,
  type RoutineBase,
  type SafetyFlag,
  type StoredTargets,
  type TargetLimits,
} from '@pt/contracts';
import { blocksDecrease, energyBasis, ENERGY_RULES, fiberFor } from '../nutrition/targets';
import { referenceWeightKg } from '../nutrition/focus';
import type { PlanChanges } from '../plan/changes';
import type { FormErrorCode } from '../profile/form';
import { canPlan } from '../plan/horizon';
import { storedProfileContext } from '../profile/evaluate';
import type { WeightPoint } from '../weight/trend';

/**
 * A professional's proposals (spec 022 part b): the limits of a nutritionist's targets (AC13, D35,
 * D36), the targets in use (AC17, D28, D29), the expiries (AC15, AC18, D34), a plan accepted by
 * replacing or adding (AC15, D27) and a routine changed since its proposal (AC16). Pure: the clock and
 * the client's today come from the API.
 */

const DAY_MS = 24 * 3_600_000;
const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const;

/**
 * The rules a nutritionist's targets keep on top of the kcal range (D36). PROVISIONAL: the professional
 * review decides the protein bounds and the minimum fat share for overrides (Open questions).
 */
export const OVERRIDE_RULES = {
  /** The RDA: below it no professional target is accepted. */
  proteinMinGPerKg: 0.8,
  /** The top of the IOM AMDR, as the computed targets. */
  proteinMaxKcalRatio: ENERGY_RULES.proteinMaxKcalRatio,
  fatMinKcalRatio: ENERGY_RULES.fatMinKcalRatio,
  fatMinGPerKg: ENERGY_RULES.fatMinGPerKg,
  /** The macros' energy may differ from the kcal by this share. */
  energyTolerance: 0.05,
  /**
   * ...and stays within the kcal range itself (domain review: eating to the macros must not go below
   * the floor or into a deficit the range forbids), give or take one gram of carbohydrate of rounding.
   */
  energySlackKcal: 4,
} as const;

const roundTo10 = (kcal: number) => Math.round(kcal / 10) * 10;
const ceilTo10 = (kcal: number) => Math.ceil(kcal / 10) * 10;

// ── Targets (AC13, AC17) ──────────────────────────────────────────────────────────────────────────

/**
 * The kcal range of a targets proposal for this client and the weight its macros are checked against,
 * or null when no targets can be proposed (AC13): `ed_soft_stop`, a pregnancy, no numeric targets, a
 * profile without a job (before spec 002). The range follows the applied goal (D35), never goes below
 * the floor or the BMR, never gives a deficit to a profile that gets none, and is rounded as the
 * computed targets (10 kcal), so the app's own targets always fit. `kcalSafeMin` is the floor and the
 * largest deficit whatever the goal (none for a profile that gets none): accepted targets are checked
 * against it each time they are read (D37).
 */
export function targetLimits(
  profile: Profile,
  today: string,
  /** The weight log of at least the last 7 days (the low-BMI recovery rule). */
  weights: readonly WeightPoint[],
): TargetLimits | null {
  const { jobActivity } = profile;
  if (jobActivity === null) return null;
  const context = storedProfileContext({ ...profile, jobActivity }, today, weights);
  if (!context) return null;
  const { safety, snapshot } = context;
  if (!safety.targetsAllowed) return null;
  // A minor cannot link (AC22); refused here too, so the rule never rests on the link alone.
  const refused: readonly SafetyFlag[] = ['ed_soft_stop', 'pregnancy', 'teen_limited'];
  if (safety.flags.some((flag) => refused.includes(flag))) return null;

  const { tdee, floor, maxDeficit, maxSurplus } = energyBasis(snapshot, safety);
  const goal = safety.appliedGoal;
  let lower = goal === 'lose' ? tdee - maxDeficit : goal === 'gain' ? tdee : tdee - maxSurplus;
  const upper = goal === 'lose' ? tdee : tdee + maxSurplus;
  const noDeficit = blocksDecrease(safety.flags);
  if (noDeficit) lower = Math.max(lower, tdee);
  const kcalMin = Math.max(roundTo10(lower), ceilTo10(floor));
  const safeLower = noDeficit ? tdee : tdee - maxDeficit;
  return {
    kcalMin,
    kcalMax: Math.max(roundTo10(upper), kcalMin),
    kcalSafeMin: Math.min(Math.max(roundTo10(safeLower), ceilTo10(floor)), kcalMin),
    referenceWeightKg: referenceWeightKg(snapshot.profile.heightCm, snapshot.profile.weightKg),
  };
}

/** The energy of the macros: 4 kcal a gram of protein and of carbohydrate, 9 of fat. */
export function macrosKcal(targets: Pick<ProposedTargets, 'proteinG' | 'carbsG' | 'fatG'>): number {
  return (
    targets.proteinG * KCAL_PER_G.protein +
    targets.carbsG * KCAL_PER_G.carbs +
    targets.fatG * KCAL_PER_G.fat
  );
}

/**
 * The grams the macros must keep for a kcal value (D36), for the checks and the form's hints, and the
 * energy they must add up to when proposed: within 5 % of the kcal and within the kcal range. With
 * kcal out of the range, no energy keeps both (`energyMinKcal` above `energyMaxKcal`).
 */
export function targetOverrideBounds(
  kcal: number,
  limits: TargetLimits,
): {
  proteinMinG: number;
  proteinMaxG: number;
  fatMinG: number;
  energyMinKcal: number;
  energyMaxKcal: number;
} {
  const weight = limits.referenceWeightKg;
  const slack = OVERRIDE_RULES.energySlackKcal;
  return {
    proteinMinG: Math.ceil(OVERRIDE_RULES.proteinMinGPerKg * weight),
    proteinMaxG: Math.floor((kcal * OVERRIDE_RULES.proteinMaxKcalRatio) / KCAL_PER_G.protein),
    fatMinG: Math.max(
      Math.ceil((kcal * OVERRIDE_RULES.fatMinKcalRatio) / KCAL_PER_G.fat),
      Math.ceil(OVERRIDE_RULES.fatMinGPerKg * weight),
    ),
    energyMinKcal: Math.max(
      Math.ceil(kcal * (1 - OVERRIDE_RULES.energyTolerance)),
      limits.kcalMin - slack,
    ),
    energyMaxKcal: Math.min(
      Math.floor(kcal * (1 + OVERRIDE_RULES.energyTolerance)),
      limits.kcalMax + slack,
    ),
  };
}

/** The targets form as typed: every field is text. */
export interface TargetsFormFields {
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
}

export type ParsedTargetsForm =
  | { ok: true; targets: ProposedTargets }
  | {
      ok: false;
      errors: Partial<Record<keyof TargetsFormFields, FormErrorCode>>;
      /** The fields that did read, for the hints that follow the kcal while the form is incomplete. */
      values: Partial<ProposedTargets>;
    };

/** Digits, or digits in groups of three ("1.850", "2 100"): the kcal and grams are whole. */
const WHOLE = /^(\d+|\d{1,3}(?:[.\s]\d{3})+)$/;

/**
 * The targets form of a professional (AC13): whole kcal from 1 and grams from 0, within the
 * contract's maximums. The rules of the client (`checkTargetOverride`) come after.
 */
export function parseTargetsForm(fields: TargetsFormFields): ParsedTargetsForm {
  const errors: Partial<Record<keyof TargetsFormFields, FormErrorCode>> = {};
  const values: Partial<ProposedTargets> = {};
  const read = (key: keyof TargetsFormFields, min: number, max: number) => {
    const text = fields[key].trim();
    if (text === '') errors[key] = 'required';
    else if (!WHOLE.test(text)) errors[key] = 'invalid_number';
    else {
      const value = Number(text.replace(/[.\s]/g, ''));
      if (value < min) errors[key] = 'too_small';
      else if (value > max) errors[key] = 'too_big';
      else values[key] = value;
    }
  };
  read('kcal', 1, PRO_LIMITS.proposalKcalMax);
  read('proteinG', 0, PRO_LIMITS.proposalMacroMaxG);
  read('carbsG', 0, PRO_LIMITS.proposalMacroMaxG);
  read('fatG', 0, PRO_LIMITS.proposalMacroMaxG);
  const { kcal, proteinG, carbsG, fatG } = values;
  if (
    Object.keys(errors).length > 0 ||
    kcal === undefined ||
    proteinG === undefined ||
    carbsG === undefined ||
    fatG === undefined
  ) {
    return { ok: false, errors, values };
  }
  return { ok: true, targets: { kcal, proteinG, carbsG, fatG } };
}

export type TargetOverrideErrors = Partial<{
  kcal: 'too_low' | 'too_high';
  proteinG: 'too_low' | 'too_high';
  fatG: 'too_low';
  /**
   * The macros' energy is more than 5 % away from the kcal or outside the kcal range; also a value
   * that is not a whole number of at least 0 (the check fails closed).
   */
  macros: 'mismatch';
}>;

/**
 * The rules a nutritionist's targets break; empty when they keep every one. When proposed and
 * accepted, all of them (AC13). When read again (`read`, D37), only the safety ones: the floor and the
 * largest deficit (`kcalSafeMin`), protein at most 35 % and fat at least 20 % of the kcal, and the
 * macros' energy; the minimums in g/kg and the top of the range move with the client's progress (a
 * weight lost, BMI 30 crossed) and are not checked again.
 */
export function checkTargetOverride(
  targets: ProposedTargets,
  limits: TargetLimits,
  when: 'proposed' | 'read' = 'proposed',
): TargetOverrideErrors {
  const read = when === 'read';
  const kcalMin = read ? limits.kcalSafeMin : limits.kcalMin;
  const kcalMax = read ? Number.POSITIVE_INFINITY : limits.kcalMax;
  const errors: TargetOverrideErrors = {};
  const { kcal, proteinG, carbsG, fatG } = targets;
  const values = [kcal, proteinG, carbsG, fatG];
  if (!values.every((v) => Number.isInteger(v) && v >= 0) || kcal === 0) {
    return { macros: 'mismatch' };
  }
  if (kcal < kcalMin) errors.kcal = 'too_low';
  else if (kcal > kcalMax) errors.kcal = 'too_high';
  const bounds = targetOverrideBounds(kcal, limits);
  const proteinMinG = read ? 0 : bounds.proteinMinG;
  const fatMinG = read
    ? Math.ceil((kcal * OVERRIDE_RULES.fatMinKcalRatio) / KCAL_PER_G.fat)
    : bounds.fatMinG;
  if (proteinG < proteinMinG) errors.proteinG = 'too_low';
  else if (proteinG > bounds.proteinMaxG) errors.proteinG = 'too_high';
  if (fatG < fatMinG) errors.fatG = 'too_low';
  const energy = macrosKcal(targets);
  const slack = OVERRIDE_RULES.energySlackKcal;
  if (
    Math.abs(energy - kcal) > kcal * OVERRIDE_RULES.energyTolerance ||
    energy < kcalMin - slack ||
    energy > kcalMax + slack
  ) {
    errors.macros = 'mismatch';
  }
  return errors;
}

/** A stored override, as the API reads it. */
export interface StoredOverride extends ProposedTargets {
  setAt: string;
  suspendedAt: string | null;
}

/**
 * The targets in use (AC17, D28): the nutritionist's while the profile allows them, else the computed
 * ones. An override that breaks a safety rule when read (D37) is suspended once (`suspendNow`: the API
 * stores it) and stays suspended, so the targets never flip with a weight near a bound (D29).
 */
export function effectiveTargets(input: {
  computed: StoredTargets | null;
  override: StoredOverride | null;
  /** The client's limits today; null when no targets can be set. */
  limits: TargetLimits | null;
}): { targets: StoredTargets | null; applied: boolean; suspendNow: boolean } {
  const { computed, override, limits } = input;
  if (!override || override.suspendedAt !== null) {
    return { targets: computed, applied: false, suspendNow: false };
  }
  const safe =
    limits !== null && Object.keys(checkTargetOverride(override, limits, 'read')).length === 0;
  if (!safe) return { targets: computed, applied: false, suspendNow: true };
  return {
    targets: {
      kcal: override.kcal,
      proteinG: override.proteinG,
      carbsG: override.carbsG,
      fatG: override.fatG,
      fiberG: fiberFor(override.kcal),
      formulaVersion: TARGET_OVERRIDE_FORMULA,
      clampedReason: null,
      validFrom: override.setAt,
    },
    applied: true,
    suspendNow: false,
  };
}

// ── Expiries and decisions (AC15, AC18, D34) ──────────────────────────────────────────────────────

/** A routine or targets proposal expires 14 days after it was sent; a plan expires with its days. */
export function proposalExpiresAt(kind: ProposalKind, sentAt: Date): Date | null {
  return kind === 'plan'
    ? null
    : new Date(sentAt.getTime() + PRO_LIMITS.proposalExpiryDays * DAY_MS);
}

/**
 * Why a proposal cannot be decided now (409), or null when the client can accept or reject it: a plan
 * whose last day has passed or a routine or targets proposal past its time is `proposal_expired`
 * (D34); one already decided or withdrawn is `proposal_decided`.
 */
export function proposalDecision(
  proposal: {
    kind: ProposalKind;
    status: ProposalStatus;
    lastDate: string | null;
    expiresAt: string | null;
  },
  /** The client's today. */
  today: string,
  now: Date,
): Extract<ApiErrorCode, 'proposal_decided' | 'proposal_expired'> | null {
  // An expiry already written when read (D3) answers as one found now.
  if (proposal.status === 'expired') return 'proposal_expired';
  if (proposal.status !== 'pending') return 'proposal_decided';
  const expired =
    proposal.kind === 'plan'
      ? proposal.lastDate !== null && proposal.lastDate < today
      : proposal.expiresAt !== null && now.getTime() >= Date.parse(proposal.expiresAt);
  return expired ? 'proposal_expired' : null;
}

/** How many more proposals a link may have pending (AC18 limits: 5). */
export function pendingProposalsLeft(pending: number): number {
  return Math.max(0, PRO_LIMITS.pendingProposalsPerLink - pending);
}

// ── Scopes (AC11–AC13, AC21, D32) ─────────────────────────────────────────────────────────────────

type ScopedProposal =
  | { kind: 'plan'; mealItems: readonly unknown[]; workouts: readonly unknown[] }
  | { kind: 'routine' }
  | { kind: 'targets' };

/** The scopes a proposal needs: meals and targets nutrition, sessions and the routine training. */
export function proposalScopes(proposal: ScopedProposal): ProScope[] {
  switch (proposal.kind) {
    case 'routine':
      return ['training'];
    case 'targets':
      return ['nutrition'];
    case 'plan': {
      const scopes: ProScope[] = [];
      if (proposal.mealItems.length > 0) scopes.push('nutrition');
      if (proposal.workouts.length > 0) scopes.push('training');
      return scopes;
    }
  }
}

// ── Plans (AC11, AC15, D27, D34) ──────────────────────────────────────────────────────────────────

type PlanPayload = Extract<ProposalPayload, { kind: 'plan' }>;
type PlanContent = Extract<ProposalContent, { kind: 'plan' }>;

/**
 * A plan proposal's days must be in the client's horizon (spec 013: today to 3 weeks ahead) and keep
 * the planner's day limits; null when they do, else the first field broken (as `validation_error`).
 */
export function checkPlanProposal(
  payload: PlanPayload,
  today: string,
): Record<string, string> | null {
  const check = (
    rows: readonly { localDate: string }[],
    side: 'mealItems' | 'workouts',
    max: number,
    tooMany: string,
  ): Record<string, string> | null => {
    const perDay = new Map<string, number>();
    for (const [i, row] of rows.entries()) {
      const field = `payload.${side}.${i}.localDate`;
      if (!canPlan(row.localDate, today)) return { [field]: 'out_of_range' };
      const count = (perDay.get(row.localDate) ?? 0) + 1;
      perDay.set(row.localDate, count);
      if (count > max) return { [field]: tooMany };
    }
    return null;
  };
  return (
    check(payload.mealItems, 'mealItems', PLAN_LIMITS.itemsPerDayMax, 'too_many_items') ??
    check(payload.workouts, 'workouts', PLAN_LIMITS.sessionsPerDayMax, 'too_many_sessions')
  );
}

/** The days of a plan proposal, in order. */
export function planProposalDays(content: {
  mealItems: readonly { localDate: string }[];
  workouts: readonly { localDate: string }[];
}): string[] {
  return [...new Set([...content.mealItems, ...content.workouts].map((r) => r.localDate))].sort();
}

/**
 * A plan proposal accepted (AC15): its rows of the days from the client's today, marked with the
 * proposal and stamped now, added to the plan or replacing, on each day, the planned items of the meal
 * types it fills and the planned sessions when it brings any (D27). Days already passed are skipped
 * (D34). `occupiedDays` are the days whose plan it would replace, for the client's choice.
 */
export function planProposalChanges(input: {
  proposalId: string;
  content: PlanContent;
  /** The client's live planned rows of the proposal's days. */
  plan: { mealItems: readonly PlannedMealItem[]; workouts: readonly PlannedWorkout[] };
  today: string;
  replace: boolean;
  recordedAt: string;
}): { changes: PlanChanges; occupiedDays: string[]; skippedDays: string[] } {
  const { content, today, recordedAt, proposalId } = input;
  const live = (row: { localDate: string }) => row.localDate >= today;
  const mark = <R extends PlannedMealItem | PlannedWorkout>(row: R): R => ({
    ...row,
    recordedAt,
    proposalId,
  });
  const meals = content.mealItems.filter(live);
  const sessions = content.workouts.filter(live);

  const mealTypes = new Map<string, Set<string>>();
  for (const row of meals) {
    mealTypes.set(row.localDate, (mealTypes.get(row.localDate) ?? new Set()).add(row.mealType));
  }
  const sessionDays = new Set(sessions.map((s) => s.localDate));
  const replacedMeals = input.plan.mealItems.filter(
    (row) => mealTypes.get(row.localDate)?.has(row.mealType) ?? false,
  );
  const replacedSessions = input.plan.workouts.filter((row) => sessionDays.has(row.localDate));
  const deleteOf = (row: { id: string }): PlanDelete => ({ id: row.id, recordedAt });

  return {
    changes: {
      mealItems: {
        upserts: meals.map(mark),
        deletes: input.replace ? replacedMeals.map(deleteOf) : [],
      },
      workouts: {
        upserts: sessions.map(mark),
        deletes: input.replace ? replacedSessions.map(deleteOf) : [],
      },
    },
    occupiedDays: planProposalDays({ mealItems: replacedMeals, workouts: replacedSessions }),
    skippedDays: planProposalDays(content).filter((day) => day < today),
  };
}

// ── Routines (AC16) ───────────────────────────────────────────────────────────────────────────────

/**
 * Whether the client's routine changed since the professional copied it (AC16: 409 `stale`): edited,
 * replaced, deleted, or created when there was none.
 */
export function routineProposalStale(
  base: RoutineBase,
  current: { id: string; recordedAt: string } | null,
): boolean {
  if (base === null) return current !== null;
  return (
    current === null ||
    current.id !== base.programId ||
    Date.parse(current.recordedAt) !== Date.parse(base.recordedAt)
  );
}

// ── The weekly review under an override (AC17, D38) ──────────────────────────────────────────────

interface TargetsFrom {
  fromDate: string;
  kcal: number;
}

/**
 * The kcal in use by day, for the weekly review (D38): the computed targets' history, with the
 * nutritionist's kcal from the day the override was set until the day it ended (suspended or
 * removed), when the computed targets of that day apply again.
 */
export function targetsHistoryInUse(
  history: readonly TargetsFrom[],
  override: { kcal: number; fromDate: string; toDate: string | null } | null,
): TargetsFrom[] {
  if (!override) return [...history];
  const { fromDate, toDate } = override;
  if (toDate !== null && toDate <= fromDate) return [...history];
  const during = (day: string) => day >= fromDate && (toDate === null || day < toDate);
  const byDate = (a: TargetsFrom, b: TargetsFrom) => a.fromDate.localeCompare(b.fromDate);
  const kept = history.filter((row) => !during(row.fromDate));
  const inUse = [...kept, { fromDate, kcal: override.kcal }];
  if (toDate !== null && !kept.some((row) => row.fromDate === toDate)) {
    const resumed = history
      .filter((row) => row.fromDate <= toDate)
      .sort(byDate)
      .at(-1);
    if (resumed) inUse.push({ fromDate: toDate, kcal: resumed.kcal });
  }
  return inUse.sort(byDate);
}

/**
 * The last day the targets in use changed (D38): a calibration change, or an override set or ended.
 * The review proposes nothing until both weeks it compares start after it.
 */
export function targetsChangedOn(
  calibratedOn: string | null,
  override: { fromDate: string; toDate: string | null } | null,
): string | null {
  const days = [calibratedOn, override?.fromDate ?? null, override?.toDate ?? null];
  return (
    days
      .filter((day): day is string => day !== null)
      .sort()
      .at(-1) ?? null
  );
}
