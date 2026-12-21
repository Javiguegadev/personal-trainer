import {
  EMPTY_WEEK,
  PRO_LIMITS,
  TARGET_OVERRIDE_FORMULA,
  type JobActivity,
  type PlannedActivity,
  type Profile,
  type ProposalContent,
  type StoredTargets,
  type TargetLimits,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { energyBasis } from '../nutrition/targets';
import { plannedItem, plannedSession, RECORDED, TODAY, uuid } from '../plan/test-fixtures';
import { evaluateStoredProfile, storedProfileContext } from '../profile/evaluate';
import {
  checkPlanProposal,
  checkTargetOverride,
  effectiveTargets,
  macrosKcal,
  OVERRIDE_RULES,
  parseTargetsForm,
  pendingProposalsLeft,
  planProposalChanges,
  planProposalDays,
  proposalDecision,
  proposalExpiresAt,
  proposalScopes,
  routineProposalStale,
  targetLimits,
  targetOverrideBounds,
  targetsChangedOn,
  targetsHistoryInUse,
} from './proposals';

/**
 * Proposals of a professional (spec 022 part b): the limits of a nutritionist's targets (AC13, D35,
 * D36), the targets in use (AC17, D28, D29), the expiries (AC15, AC18, D34), a plan accepted by
 * replacing or adding (AC15, D27) and a routine changed since (AC16).
 */

const NOW = new Date('2026-11-25T10:00:00.000Z');

const gym: PlannedActivity = {
  kind: 'strength',
  label: null,
  sessionsPerWeek: 3,
  minutesPerSession: 60,
  intensity: 'moderate',
  days: [],
};

type StoredProfile = Profile & { jobActivity: JobActivity };

function profile(over: Partial<StoredProfile> = {}): StoredProfile {
  return {
    sex: 'male',
    birthDate: '1996-01-01',
    heightCm: 178,
    weightKg: 80,
    targetWeightKg: null,
    jobActivity: 'sedentary',
    plannedActivities: [gym],
    requestedGoal: 'lose',
    goal: 'lose',
    trainingFocus: 'general_fitness',
    safetyFlags: [],
    injuries: null,
    units: 'metric',
    locale: 'es',
    onboardingCompletedAt: '2026-10-20T10:00:00.000Z',
    week: EMPTY_WEEK,
    trainingExperience: null,
    equipmentAccess: null,
    injuryAreas: [],
    energyCalibrationKcal: 0,
    ...over,
  };
}

/** The unrounded energy numbers of a profile, as `computeTargets` reads them. */
function basisOf(p: StoredProfile) {
  const context = storedProfileContext(p, TODAY);
  if (!context) throw new Error('fixture must not be blocked');
  return energyBasis(context.snapshot, context.safety);
}

/** The targets the app computes for a profile today. */
function computedOf(p: StoredProfile) {
  const evaluation = evaluateStoredProfile(p, p.weightKg, TODAY);
  if (evaluation.kind !== 'ok' || !evaluation.targets) throw new Error('fixture needs targets');
  return evaluation.targets;
}

function limitsOf(p: StoredProfile): TargetLimits {
  const limits = targetLimits(p, TODAY, []);
  if (!limits) throw new Error('expected limits');
  return limits;
}

const tens = (kcal: number) => Math.round(kcal / 10) * 10;

describe('targetLimits: the kcal of a targets proposal follow the applied goal (AC13, D35)', () => {
  it('lose: from TDEE minus the largest deficit to TDEE', () => {
    const p = profile();
    const { tdee, maxDeficit, floor } = basisOf(p);
    expect(tdee - maxDeficit).toBeGreaterThan(floor);
    expect(limitsOf(p)).toEqual({
      kcalMin: tens(tdee - maxDeficit),
      kcalMax: tens(tdee),
      kcalSafeMin: tens(tdee - maxDeficit),
      referenceWeightKg: 80,
    });
  });

  it('maintain: TDEE plus or minus the largest surplus', () => {
    const p = profile({ requestedGoal: 'maintain', goal: 'maintain' });
    const { tdee, maxSurplus } = basisOf(p);
    expect(limitsOf(p)).toMatchObject({
      kcalMin: tens(tdee - maxSurplus),
      kcalMax: tens(tdee + maxSurplus),
    });
  });

  it('gain: from TDEE to TDEE plus the largest surplus', () => {
    const p = profile({ requestedGoal: 'gain', goal: 'gain' });
    const { tdee, maxSurplus } = basisOf(p);
    expect(limitsOf(p)).toMatchObject({ kcalMin: tens(tdee), kcalMax: tens(tdee + maxSurplus) });
  });

  it('keeps as the safety minimum the floor and the largest deficit, whatever the goal (D37)', () => {
    for (const goal of ['maintain', 'gain'] as const) {
      const p = profile({ requestedGoal: goal, goal });
      const { tdee, maxDeficit } = basisOf(p);
      expect(limitsOf(p).kcalSafeMin).toBe(tens(tdee - maxDeficit));
    }
    // A profile that gets no deficit: TDEE.
    const low = profile({ weightKg: 58.3, requestedGoal: 'lose', goal: 'maintain' });
    expect(limitsOf(low).kcalSafeMin).toBe(limitsOf(low).kcalMin);
  });

  it('never goes below the floor or the BMR', () => {
    // A small, light, sedentary woman: TDEE minus the deficit is under 1200 kcal.
    const p = profile({
      sex: 'female',
      birthDate: '1960-01-01',
      heightCm: 152,
      weightKg: 52,
      plannedActivities: [],
    });
    const { tdee, maxDeficit, floor } = basisOf(p);
    expect(tdee - maxDeficit).toBeLessThan(floor);
    const limits = limitsOf(p);
    expect(limits.kcalMin).toBe(Math.ceil(floor / 10) * 10);
    expect(limits.kcalMax).toBeGreaterThanOrEqual(limits.kcalMin);
  });

  it('gives no deficit to a profile that gets none (NO_DECREASE_FLAGS)', () => {
    // BMI 18.4: low BMI, the goal is maintain and the band does not go below TDEE.
    const p = profile({ weightKg: 58.3, requestedGoal: 'lose', goal: 'maintain' });
    const { tdee } = basisOf(p);
    expect(limitsOf(p).kcalMin).toBeGreaterThanOrEqual(tens(tdee));
  });

  it('uses the BMI-25 weight from BMI 30 for the macros', () => {
    const p = profile({ weightKg: 110 });
    expect(limitsOf(p).referenceWeightKg).toBeCloseTo(25 * 1.78 * 1.78, 5);
  });

  it('allows none under ed_soft_stop, a pregnancy or without a job (AC13)', () => {
    expect(targetLimits(profile({ safetyFlags: ['ed_soft_stop'] }), TODAY, [])).toBeNull();
    expect(targetLimits(profile({ safetyFlags: ['pregnancy'] }), TODAY, [])).toBeNull();
    expect(targetLimits({ ...profile(), jobActivity: null } as Profile, TODAY, [])).toBeNull();
  });

  it('allows none for a minor (AC22), as a guard besides the link', () => {
    const teen = profile({ birthDate: '2010-06-01', requestedGoal: 'maintain', goal: 'maintain' });
    expect(targetLimits(teen, TODAY, [])).toBeNull();
  });

  it('starts at the BMR when it is above the sex minimum and TDEE minus the deficit', () => {
    // Seated, no training and a calibration of −300 kcal: TDEE is 1.4 × 1767.5 − 300 = 2174.5 kcal,
    // and TDEE − 20 % = 1739.6 kcal is under the BMR (1767.5 kcal), itself above 1500 kcal.
    const p = profile({ plannedActivities: [], energyCalibrationKcal: -300 });
    const { bmr, floor, tdee, maxDeficit } = basisOf(p);
    expect(floor).toBe(bmr);
    expect(tdee - maxDeficit).toBeLessThan(bmr);
    expect(limitsOf(p).kcalMin).toBe(Math.ceil(bmr / 10) * 10);
  });

  it('drops a negative calibration for a profile that gets no deficit', () => {
    const low = { weightKg: 58.3, requestedGoal: 'lose' as const, goal: 'maintain' as const };
    const calibrated = profile({ ...low, energyCalibrationKcal: -200 });
    expect(basisOf(calibrated).calibrationKcal).toBe(0);
    expect(limitsOf(calibrated)).toEqual(limitsOf(profile(low)));
  });

  it('gives the smaller deficit to a sport-performance focus', () => {
    const p = profile({ trainingFocus: 'sport_performance' });
    const { tdee, maxDeficit } = basisOf(p);
    expect(maxDeficit).toBeCloseTo(Math.min(tdee * 0.1, 300), 6);
    expect(limitsOf(p).kcalMin).toBe(tens(tdee - maxDeficit));
  });

  it("accepts the app's own targets for every goal", () => {
    for (const goal of ['lose', 'maintain', 'gain'] as const) {
      const p = profile({ requestedGoal: goal, goal });
      const { kcal, proteinG, carbsG, fatG } = computedOf(p);
      expect(checkTargetOverride({ kcal, proteinG, carbsG, fatG }, limitsOf(p))).toEqual({});
    }
  });
});

describe('checkTargetOverride: the rules of a nutritionist targets (AC13, D36)', () => {
  const limits: TargetLimits = {
    kcalMin: 1900,
    kcalMax: 2400,
    kcalSafeMin: 1900,
    referenceWeightKg: 80,
  };
  // 2000 kcal: protein 140 g (560 kcal), fat 60 g (540 kcal, 27 %), carbs 225 g (900 kcal).
  const ok = { kcal: 2000, proteinG: 140, carbsG: 225, fatG: 60 };

  it('accepts targets within every rule', () => {
    expect(checkTargetOverride(ok, limits)).toEqual({});
  });

  it('names the kcal below or above the range', () => {
    expect(checkTargetOverride({ ...ok, kcal: 1890 }, limits)).toMatchObject({ kcal: 'too_low' });
    expect(checkTargetOverride({ ...ok, kcal: 2410 }, limits)).toMatchObject({ kcal: 'too_high' });
  });

  it('keeps protein from 0.8 g/kg to 35 % of the kcal', () => {
    const bounds = targetOverrideBounds(2000, limits);
    expect(bounds.proteinMinG).toBe(64);
    expect(bounds.proteinMaxG).toBe(175);
    const low = { ...ok, proteinG: 63, carbsG: 302 };
    expect(checkTargetOverride(low, limits)).toEqual({ proteinG: 'too_low' });
    const high = { ...ok, proteinG: 176, carbsG: 189 };
    expect(checkTargetOverride(high, limits)).toEqual({ proteinG: 'too_high' });
  });

  it('keeps fat at least 20 % of the kcal and 0.6 g/kg', () => {
    // 2000 kcal and 80 kg: 20 % is 45 g, 0.6 g/kg is 48 g.
    expect(targetOverrideBounds(2000, limits).fatMinG).toBe(48);
    const low = { ...ok, fatG: 47, carbsG: 254 };
    expect(checkTargetOverride(low, limits)).toEqual({ fatG: 'too_low' });
    // 2000 kcal and 60 kg: 0.6 g/kg is 36 g, 20 % is 45 g.
    expect(targetOverrideBounds(2000, { ...limits, referenceWeightKg: 60 }).fatMinG).toBe(45);
  });

  it("asks the macros' energy to be within 5 % of the kcal", () => {
    // 4 × 140 + 4 × 225 + 9 × 60 = 2000; 5 % is 100 kcal.
    expect(checkTargetOverride({ ...ok, carbsG: 250 }, limits)).toEqual({});
    expect(checkTargetOverride({ ...ok, carbsG: 251 }, limits)).toEqual({ macros: 'mismatch' });
    expect(checkTargetOverride({ ...ok, carbsG: 199 }, limits)).toEqual({ macros: 'mismatch' });
  });

  it("keeps the macros' energy within the kcal range too (domain review)", () => {
    // 1900 kcal at the bottom of the range, macros of 1820 kcal: within 5 %, but eating to them is a
    // deficit beyond the largest one.
    const under = { kcal: 1900, proteinG: 140, carbsG: 180, fatG: 60 };
    expect(checkTargetOverride(under, limits)).toEqual({ macros: 'mismatch' });
    // One gram of carbohydrate of rounding is allowed.
    expect(checkTargetOverride({ ...under, carbsG: 199 }, limits)).toEqual({});
    // At the floor: 1200 kcal whose macros come to 1140 kcal.
    const floor: TargetLimits = {
      kcalMin: 1200,
      kcalMax: 1500,
      kcalSafeMin: 1200,
      referenceWeightKg: 55,
    };
    const atFloor = { kcal: 1200, proteinG: 90, carbsG: 105, fatG: 40 };
    expect(checkTargetOverride(atFloor, floor)).toEqual({ macros: 'mismatch' });
    // And above the range: 2400 kcal whose macros come to 2500 kcal.
    const over = { kcal: 2400, proteinG: 150, carbsG: 300, fatG: 78 };
    expect(checkTargetOverride(over, limits)).toEqual({ macros: 'mismatch' });
  });

  it('fails closed on a value that is not a whole number of at least 0', () => {
    expect(checkTargetOverride({ ...ok, kcal: Number.NaN }, limits)).toEqual({
      macros: 'mismatch',
    });
    expect(checkTargetOverride({ ...ok, carbsG: -1 }, limits)).toEqual({ macros: 'mismatch' });
    expect(checkTargetOverride({ ...ok, fatG: 60.5 }, limits)).toEqual({ macros: 'mismatch' });
  });

  it("gives the form the macros' energy that keeps both rules", () => {
    // 2000 kcal: within 5 % (1900–2100) and within the range (1896–2404).
    expect(targetOverrideBounds(2000, limits)).toMatchObject({
      energyMinKcal: 1900,
      energyMaxKcal: 2100,
    });
    // 1900 kcal at the bottom: the range's 1896 is above 5 % under (1805).
    expect(targetOverrideBounds(1900, limits)).toMatchObject({
      energyMinKcal: 1896,
      energyMaxKcal: 1995,
    });
    const under = { kcal: 1900, proteinG: 140, carbsG: 199, fatG: 60 };
    expect(macrosKcal(under)).toBe(1896);
    expect(checkTargetOverride(under, limits)).toEqual({});
    expect(macrosKcal({ ...under, carbsG: 198 })).toBe(1892);
    expect(checkTargetOverride({ ...under, carbsG: 198 }, limits)).toEqual({ macros: 'mismatch' });
    // Kcal under the range: no energy keeps both rules.
    const low = targetOverrideBounds(1500, limits);
    expect(low.energyMinKcal).toBeGreaterThan(low.energyMaxKcal);
  });

  it('states its rules once, provisional until the professional review', () => {
    expect(OVERRIDE_RULES).toEqual({
      proteinMinGPerKg: 0.8,
      proteinMaxKcalRatio: 0.35,
      fatMinKcalRatio: 0.2,
      fatMinGPerKg: 0.6,
      energyTolerance: 0.05,
      energySlackKcal: 4,
    });
  });
});

describe('parseTargetsForm: the targets form as typed (AC13)', () => {
  const fields = { kcal: '2000', proteinG: '140', carbsG: '225', fatG: '60' };

  it('reads whole numbers, with spaces and thousands groups', () => {
    expect(parseTargetsForm(fields)).toEqual({
      ok: true,
      targets: { kcal: 2000, proteinG: 140, carbsG: 225, fatG: 60 },
    });
    expect(parseTargetsForm({ ...fields, kcal: ' 1.850 ', carbsG: '0' })).toEqual({
      ok: true,
      targets: { kcal: 1850, proteinG: 140, carbsG: 0, fatG: 60 },
    });
    expect(parseTargetsForm({ ...fields, kcal: '2 100' })).toMatchObject({
      ok: true,
      targets: { kcal: 2100 },
    });
  });

  it('names each field that is empty, not a whole number or too big', () => {
    expect(
      parseTargetsForm({ kcal: '', proteinG: '140,5', carbsG: 'mucho', fatG: '1001' }),
    ).toEqual({
      ok: false,
      errors: {
        kcal: 'required',
        proteinG: 'invalid_number',
        carbsG: 'invalid_number',
        fatG: 'too_big',
      },
      values: {},
    });
    expect(parseTargetsForm({ ...fields, kcal: '0' })).toMatchObject({
      ok: false,
      errors: { kcal: 'too_small' },
    });
    expect(parseTargetsForm({ ...fields, kcal: '6001' })).toMatchObject({
      ok: false,
      errors: { kcal: 'too_big' },
    });
    expect(parseTargetsForm({ ...fields, kcal: '18.50' })).toMatchObject({
      ok: false,
      errors: { kcal: 'invalid_number' },
    });
  });

  it('keeps the fields that read, so the hints follow the kcal while the form is incomplete', () => {
    expect(parseTargetsForm({ ...fields, fatG: '' })).toEqual({
      ok: false,
      errors: { fatG: 'required' },
      values: { kcal: 2000, proteinG: 140, carbsG: 225 },
    });
  });
});

describe('effectiveTargets: the targets in use (AC17, D28, D29)', () => {
  const computed: StoredTargets = {
    kcal: 2100,
    proteinG: 144,
    carbsG: 230,
    fatG: 60,
    fiberG: 29,
    formulaVersion: 'targets-v4',
    clampedReason: null,
    validFrom: '2026-11-01T10:00:00.000Z',
  };
  const limits: TargetLimits = {
    kcalMin: 1900,
    kcalMax: 2400,
    kcalSafeMin: 1900,
    referenceWeightKg: 80,
  };
  const override = {
    kcal: 2000,
    proteinG: 140,
    carbsG: 225,
    fatG: 60,
    setAt: '2026-11-20T09:00:00.000Z',
    suspendedAt: null,
  };

  it('are the computed ones without an override', () => {
    expect(effectiveTargets({ computed, override: null, limits })).toEqual({
      targets: computed,
      applied: false,
      suspendNow: false,
    });
  });

  it("are the nutritionist's while the profile allows them, with their fibre", () => {
    expect(effectiveTargets({ computed, override, limits })).toEqual({
      targets: {
        kcal: 2000,
        proteinG: 140,
        carbsG: 225,
        fatG: 60,
        fiberG: 28,
        formulaVersion: TARGET_OVERRIDE_FORMULA,
        clampedReason: null,
        validFrom: override.setAt,
      },
      applied: true,
      suspendNow: false,
    });
  });

  it('are the computed ones once the override is unsafe, and suspend it once (D29)', () => {
    const lower = { ...limits, kcalMin: 2050, kcalSafeMin: 2050 };
    expect(effectiveTargets({ computed, override, limits: lower })).toEqual({
      targets: computed,
      applied: false,
      suspendNow: true,
    });
    // ed_soft_stop or a pregnancy: no targets can be set.
    expect(effectiveTargets({ computed, override, limits: null })).toMatchObject({
      applied: false,
      suspendNow: true,
    });
    // Already suspended: it stays so, even if the profile allows it again.
    const suspended = { ...override, suspendedAt: '2026-11-22T09:00:00.000Z' };
    expect(effectiveTargets({ computed, override: suspended, limits })).toEqual({
      targets: computed,
      applied: false,
      suspendNow: false,
    });
  });

  it('are kept through normal progress: only the safety rules suspend them (D37)', () => {
    const applied = (l: TargetLimits) =>
      effectiveTargets({ computed, override, limits: l }).applied;
    // A weight lost: the top of the range is now under the override.
    expect(applied({ ...limits, kcalMax: 1950 })).toBe(true);
    // BMI 30 crossed downward: the reference weight jumps, and with it the minimums in g/kg.
    expect(applied({ ...limits, referenceWeightKg: 110 })).toBe(true);
    // A gain goal whose TDEE rose: the bottom of the range is over it, the safety minimum is not.
    expect(applied({ ...limits, kcalMin: 2050 })).toBe(true);
    // Under the safety minimum, protein over 35 %, fat under 20 %: suspended.
    expect(applied({ ...limits, kcalSafeMin: 2010 })).toBe(false);
    const read = (t: typeof override) => checkTargetOverride(t, limits, 'read');
    expect(read({ ...override, proteinG: 176, carbsG: 189 })).toEqual({ proteinG: 'too_high' });
    expect(read({ ...override, fatG: 44, carbsG: 261 })).toEqual({ fatG: 'too_low' });
  });
});

describe('expiries and decisions (AC15, AC18, D34)', () => {
  it('gives routines and targets 14 days, plans none', () => {
    expect(proposalExpiresAt('routine', NOW)?.toISOString()).toBe('2026-12-09T10:00:00.000Z');
    expect(proposalExpiresAt('targets', NOW)?.toISOString()).toBe('2026-12-09T10:00:00.000Z');
    expect(proposalExpiresAt('plan', NOW)).toBeNull();
  });

  it('expires a plan once its last day has passed, a routine or targets at their time', () => {
    const plan = { kind: 'plan' as const, status: 'pending' as const, lastDate: TODAY };
    expect(proposalDecision({ ...plan, expiresAt: null }, TODAY, NOW)).toBeNull();
    expect(proposalDecision({ ...plan, expiresAt: null }, '2026-11-26', NOW)).toBe(
      'proposal_expired',
    );
    const targets = {
      kind: 'targets' as const,
      status: 'pending' as const,
      lastDate: null,
      expiresAt: '2026-11-25T10:00:00.000Z',
    };
    expect(proposalDecision(targets, TODAY, new Date('2026-11-25T09:59:59.000Z'))).toBeNull();
    expect(proposalDecision(targets, TODAY, NOW)).toBe('proposal_expired');
  });

  it('refuses a proposal already decided or withdrawn', () => {
    for (const status of ['accepted', 'rejected', 'withdrawn'] as const) {
      expect(
        proposalDecision({ kind: 'plan', status, lastDate: TODAY, expiresAt: null }, TODAY, NOW),
      ).toBe('proposal_decided');
    }
  });

  it('answers an expiry already written as expired', () => {
    const expired = { kind: 'plan', status: 'expired', lastDate: TODAY, expiresAt: null } as const;
    expect(proposalDecision(expired, TODAY, NOW)).toBe('proposal_expired');
  });

  it('allows 5 pending proposals per link', () => {
    expect(pendingProposalsLeft(0)).toBe(PRO_LIMITS.pendingProposalsPerLink);
    expect(pendingProposalsLeft(4)).toBe(1);
    expect(pendingProposalsLeft(5)).toBe(0);
  });
});

describe('proposalScopes: what each proposal needs (AC11–AC13, D32)', () => {
  it('meals need nutrition, sessions training, a plan with both needs both', () => {
    const plan = (meals: number, sessions: number) =>
      proposalScopes({
        kind: 'plan',
        mealItems: Array.from({ length: meals }),
        workouts: Array.from({ length: sessions }),
      });
    expect(plan(2, 0)).toEqual(['nutrition']);
    expect(plan(0, 1)).toEqual(['training']);
    expect(plan(1, 1)).toEqual(['nutrition', 'training']);
    expect(proposalScopes({ kind: 'routine' })).toEqual(['training']);
    expect(proposalScopes({ kind: 'targets' })).toEqual(['nutrition']);
  });
});

describe('checkPlanProposal: days of the horizon and the day limits (AC11)', () => {
  const food = (localDate: string) => ({
    localDate,
    mealType: 'lunch' as const,
    foodId: uuid(600),
    portion: { kind: 'grams' as const, grams: 150 },
  });
  const session = (localDate: string) => ({
    kind: 'gym' as const,
    localDate,
    startMinute: null,
    name: null,
    minutes: 60,
    programSessionId: null,
    repeatWorkoutId: null,
  });

  it('takes days from today to the horizon', () => {
    const payload = { kind: 'plan' as const, mealItems: [food(TODAY)], workouts: [] };
    expect(checkPlanProposal(payload, TODAY)).toBeNull();
    // The horizon of Wednesday 25 November ends on Sunday 20 December.
    const last = { ...payload, mealItems: [food('2026-12-20')] };
    expect(checkPlanProposal(last, TODAY)).toBeNull();
    expect(checkPlanProposal({ ...payload, mealItems: [food('2026-12-21')] }, TODAY)).toEqual({
      'payload.mealItems.0.localDate': 'out_of_range',
    });
    expect(
      checkPlanProposal({ kind: 'plan', mealItems: [], workouts: [session('2026-11-24')] }, TODAY),
    ).toEqual({ 'payload.workouts.0.localDate': 'out_of_range' });
  });

  it('keeps 4 sessions a day', () => {
    const workouts = Array.from({ length: 5 }, () => session(TODAY));
    expect(checkPlanProposal({ kind: 'plan', mealItems: [], workouts }, TODAY)).toEqual({
      'payload.workouts.4.localDate': 'too_many_sessions',
    });
  });
});

describe('planProposalChanges: accepting a plan (AC15, D27, D34)', () => {
  const PROPOSAL = uuid(5000);
  const content: Extract<ProposalContent, { kind: 'plan' }> = {
    kind: 'plan',
    mealItems: [
      plannedItem({ id: uuid(5001), localDate: '2026-11-24', mealType: 'lunch' }),
      plannedItem({ id: uuid(5002), localDate: TODAY, mealType: 'lunch' }),
      plannedItem({ id: uuid(5003), localDate: '2026-11-26', mealType: 'dinner' }),
    ],
    workouts: [plannedSession({ id: uuid(5004), localDate: '2026-11-26', startMinute: 600 })],
  };
  // The client's plan: a lunch and a breakfast today, a session tomorrow.
  const plan = {
    mealItems: [
      plannedItem({ id: uuid(1), localDate: TODAY, mealType: 'lunch' }),
      plannedItem({ id: uuid(2), localDate: TODAY, mealType: 'breakfast' }),
    ],
    workouts: [plannedSession({ id: uuid(3), localDate: '2026-11-26' })],
  };
  const AT = '2026-11-25T10:00:00.000Z';

  it('lists its days, in order', () => {
    expect(planProposalDays(content)).toEqual(['2026-11-24', TODAY, '2026-11-26']);
  });

  it('adds the days from today, marked with the proposal, and skips the passed ones', () => {
    const result = planProposalChanges({
      proposalId: PROPOSAL,
      content,
      plan,
      today: TODAY,
      replace: false,
      recordedAt: AT,
    });
    expect(result.skippedDays).toEqual(['2026-11-24']);
    expect(result.changes.mealItems.upserts.map((r) => [r.id, r.proposalId, r.recordedAt])).toEqual(
      [
        [uuid(5002), PROPOSAL, AT],
        [uuid(5003), PROPOSAL, AT],
      ],
    );
    expect(result.changes.workouts.upserts.map((r) => r.proposalId)).toEqual([PROPOSAL]);
    expect(result.changes.mealItems.deletes).toEqual([]);
    expect(result.changes.workouts.deletes).toEqual([]);
  });

  it('names the days whose plan it would replace, to ask the client', () => {
    const result = planProposalChanges({
      proposalId: PROPOSAL,
      content,
      plan,
      today: TODAY,
      replace: false,
      recordedAt: AT,
    });
    expect(result.occupiedDays).toEqual([TODAY, '2026-11-26']);
  });

  it('replaces only the meal types it fills and the sessions of days it brings some', () => {
    const result = planProposalChanges({
      proposalId: PROPOSAL,
      content,
      plan,
      today: TODAY,
      replace: true,
      recordedAt: AT,
    });
    // Today's lunch goes, today's breakfast stays; tomorrow's session goes.
    expect(result.changes.mealItems.deletes).toEqual([{ id: uuid(1), recordedAt: AT }]);
    expect(result.changes.workouts.deletes).toEqual([{ id: uuid(3), recordedAt: AT }]);
  });

  it('never replaces a session of a day where it brings only meals', () => {
    const mealsOnly = { ...content, workouts: [] };
    const result = planProposalChanges({
      proposalId: PROPOSAL,
      content: mealsOnly,
      plan,
      today: TODAY,
      replace: true,
      recordedAt: AT,
    });
    expect(result.changes.workouts.deletes).toEqual([]);
    expect(result.occupiedDays).toEqual([TODAY]);
  });

  it('has nothing to apply once every day has passed', () => {
    const result = planProposalChanges({
      proposalId: PROPOSAL,
      content,
      plan: { mealItems: [], workouts: [] },
      today: '2026-11-27',
      replace: false,
      recordedAt: AT,
    });
    expect(result.changes.mealItems.upserts).toEqual([]);
    expect(result.skippedDays).toEqual(['2026-11-24', TODAY, '2026-11-26']);
  });

  it('keeps the recorded time of the content otherwise untouched', () => {
    expect(content.mealItems[0]?.recordedAt).toBe(RECORDED);
  });
});

describe('routineProposalStale: the routine changed since the proposal (AC16)', () => {
  const base = { programId: uuid(200), recordedAt: '2026-11-20T09:00:00.000Z' };

  it('is fresh while the routine is the one copied', () => {
    expect(routineProposalStale(base, { id: uuid(200), recordedAt: '2026-11-20T09:00:00Z' })).toBe(
      false,
    );
    expect(routineProposalStale(null, null)).toBe(false);
  });

  it('is stale after an edit, a new routine or a deletion', () => {
    expect(
      routineProposalStale(base, { id: uuid(200), recordedAt: '2026-11-21T09:00:00.000Z' }),
    ).toBe(true);
    expect(routineProposalStale(base, { id: uuid(201), recordedAt: base.recordedAt })).toBe(true);
    expect(routineProposalStale(base, null)).toBe(true);
    expect(routineProposalStale(null, { id: uuid(200), recordedAt: base.recordedAt })).toBe(true);
  });
});

describe('the weekly review under an override (D38)', () => {
  const history = [
    { fromDate: '2026-10-01', kcal: 2100 },
    { fromDate: '2026-11-05', kcal: 2080 },
    { fromDate: '2026-11-20', kcal: 2060 },
  ];

  it("uses the nutritionist's kcal while the override applied, then the computed ones again", () => {
    const override = { kcal: 1900, fromDate: '2026-11-03', toDate: '2026-11-15' };
    expect(targetsHistoryInUse(history, override)).toEqual([
      { fromDate: '2026-10-01', kcal: 2100 },
      { fromDate: '2026-11-03', kcal: 1900 },
      // The computed targets of the day it ended: the row of 2026-11-05.
      { fromDate: '2026-11-15', kcal: 2080 },
      { fromDate: '2026-11-20', kcal: 2060 },
    ]);
    // Still in place: every later computed row is left out.
    expect(targetsHistoryInUse(history, { ...override, toDate: null })).toEqual([
      { fromDate: '2026-10-01', kcal: 2100 },
      { fromDate: '2026-11-03', kcal: 1900 },
    ]);
    expect(targetsHistoryInUse(history, null)).toEqual(history);
    // Set and removed the same day: it never applied.
    const sameDay = { kcal: 1900, fromDate: '2026-11-03', toDate: '2026-11-03' };
    expect(targetsHistoryInUse(history, sameDay)).toEqual(history);
  });

  it('dates the last change of the targets in use', () => {
    expect(targetsChangedOn(null, null)).toBeNull();
    expect(targetsChangedOn('2026-11-01', null)).toBe('2026-11-01');
    const override = { fromDate: '2026-11-03', toDate: null };
    expect(targetsChangedOn('2026-11-01', override)).toBe('2026-11-03');
    expect(targetsChangedOn('2026-11-01', { ...override, toDate: '2026-11-10' })).toBe(
      '2026-11-10',
    );
  });
});
