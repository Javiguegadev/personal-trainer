import type { PlannedActivity, WaterTargetInput } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  intensityOfRpe,
  waterNoTargetReason,
  waterTarget,
  waterTargetInput,
  waterTrainingItems,
  type WaterLoggedSession,
  type WaterPlannedSession,
} from './target';

const input = (over: Partial<WaterTargetInput> = {}): WaterTargetInput => ({
  sex: 'female',
  weightKg: 60,
  training: [],
  physicalWorkDay: false,
  ownTargetMl: null,
  noTargetReason: null,
  ...over,
});

const sum = (parts: { ml: number }[]) => parts.reduce((total, part) => total + part.ml, 0);

describe('waterTarget, water-v1 (spec 023 AC1)', () => {
  it('a 60 kg woman, sedentary, no training → 1.6 L', () => {
    const target = waterTarget(input(), false);
    expect(target).toEqual({
      source: 'computed',
      ml: 1600,
      parts: [{ kind: 'base', ml: 1600 }],
      noTargetReason: null,
      formulaVersion: 'water-v1',
    });
  });

  it('an 80 kg man, physical job on a work day, 60 min hard → 3.3 L shown as 2,2 + 0,8 + 0,3', () => {
    const target = waterTarget(
      input({
        sex: 'male',
        weightKg: 80,
        training: [{ minutes: 60, intensity: 'hard' }],
        physicalWorkDay: true,
      }),
      false,
    );
    // 2.0 × 80 / 70 = 2.29, + 0.75 + 0.3 = 3.34 → 3.3 L; the base takes the rounding.
    expect(target.ml).toBe(3300);
    expect(target.parts).toEqual([
      { kind: 'base', ml: 2200 },
      { kind: 'training', ml: 800, minutes: 60, intensity: 'hard' },
      { kind: 'job', ml: 300 },
    ]);
    expect(sum(target.parts)).toBe(target.ml);
  });

  it('a 45 kg woman → base factor 0.85 → 1.36 → 1.4 L', () => {
    expect(waterTarget(input({ weightKg: 45 }), false).ml).toBe(1400);
  });

  it('bounds the weight factor to +25 %', () => {
    // 1.6 × 1.25 = 2.0 L for any woman from 75 kg.
    expect(waterTarget(input({ weightKg: 75 }), false).ml).toBe(2000);
    expect(waterTarget(input({ weightKg: 140 }), false).ml).toBe(2000);
  });

  it('any day above 4.5 L → 4.5 L, the excess shown as the cap part (D3)', () => {
    const target = waterTarget(
      input({
        sex: 'male',
        weightKg: 100,
        training: [{ minutes: 180, intensity: 'hard' }],
        physicalWorkDay: true,
      }),
      true,
    );
    // 2.5 + 1.5 + 0.3 + 0.5 = 4.8 → 4.5 L.
    expect(target.ml).toBe(4500);
    expect(target.parts).toEqual([
      { kind: 'base', ml: 2500 },
      { kind: 'training', ml: 1500, minutes: 180, intensity: 'hard' },
      { kind: 'job', ml: 300 },
      { kind: 'hot_day', ml: 500 },
      { kind: 'cap', ml: -300 },
    ]);
    expect(sum(target.parts)).toBe(4500);
  });

  it('sex other takes the mean base, 1.8 L at 65 kg (D2)', () => {
    expect(waterTarget(input({ sex: 'other', weightKg: 65 }), false).ml).toBe(1800);
  });

  it('adds 0.5 L on a hot day (AC4)', () => {
    const target = waterTarget(input(), true);
    expect(target.ml).toBe(2100);
    expect(target.parts).toContainEqual({ kind: 'hot_day', ml: 500 });
  });

  it('sums the training of several sessions, with no intensity when they differ', () => {
    const target = waterTarget(
      input({
        training: [
          { minutes: 30, intensity: 'light' },
          { minutes: 60, intensity: 'moderate' },
        ],
      }),
      false,
    );
    // 0.15 + 0.5 = 0.65 → 0.7 L (half up); 1.6 + 0.65 = 2.25 → 2.3 L.
    expect(target.ml).toBe(2300);
    expect(target.parts).toEqual([
      { kind: 'base', ml: 1600 },
      { kind: 'training', ml: 700, minutes: 90, intensity: null },
    ]);
  });

  it('keeps every part a multiple of 0.1 L adding up to the target, over many inputs', () => {
    for (const sex of ['female', 'male', 'other'] as const) {
      for (let weightKg = 40; weightKg <= 130; weightKg += 7) {
        for (const minutes of [0, 20, 45, 75, 200]) {
          for (const hot of [false, true]) {
            const target = waterTarget(
              input({
                sex,
                weightKg,
                training: minutes ? [{ minutes, intensity: 'moderate' }] : [],
                physicalWorkDay: weightKg % 2 === 0,
              }),
              hot,
            );
            expect(target.ml! % 100).toBe(0);
            expect(target.ml).toBeGreaterThanOrEqual(1200);
            expect(target.ml).toBeLessThanOrEqual(4500);
            expect(target.parts.every((p) => p.ml % 100 === 0)).toBe(true);
            expect(sum(target.parts)).toBe(target.ml);
          }
        }
      }
    }
  });
});

describe('waterTrainingItems (spec 023 AC2, D1, D5)', () => {
  const strength: PlannedActivity = {
    kind: 'strength',
    label: null,
    sessionsPerWeek: 3,
    minutesPerSession: 75,
    intensity: 'hard',
    days: [],
  };
  const today = '2026-12-14';
  const logged = (over: Partial<WaterLoggedSession> = {}): WaterLoggedSession => ({
    localDate: today,
    kind: 'gym',
    minutes: 60,
    sessionRpe: null,
    ...over,
  });
  const planned = (over: Partial<WaterPlannedSession> = {}): WaterPlannedSession => ({
    localDate: today,
    kind: 'cardio',
    minutes: 40,
    ...over,
  });

  it('a logged session replaces the planned ones of its kind; the others still count (spec 027 D19)', () => {
    const items = waterTrainingItems({
      date: today,
      today,
      logged: [logged()],
      planned: [planned(), planned({ kind: 'gym', minutes: 90 })],
      activities: [strength],
    });
    // The planned gym session is the logged one; the planned cardio is still to come.
    expect(items).toEqual([
      { minutes: 60, intensity: 'hard' },
      { minutes: 40, intensity: 'moderate' },
    ]);
  });

  it('on a past day counts only the logged sessions', () => {
    const items = waterTrainingItems({
      date: '2026-12-13',
      today,
      logged: [logged({ localDate: '2026-12-13' })],
      planned: [planned({ localDate: '2026-12-13' })],
      activities: [strength],
    });
    expect(items).toEqual([{ minutes: 60, intensity: 'hard' }]);
  });

  it('counts the planned ones when nothing is logged', () => {
    const items = waterTrainingItems({
      date: today,
      today,
      logged: [logged({ localDate: '2026-12-13' })],
      planned: [planned(), planned({ kind: 'gym', minutes: null })],
      activities: [strength],
    });
    // A cardio session without a cardio activity: moderate. A gym session without minutes: the
    // strength activity's 75 min.
    expect(items).toEqual([
      { minutes: 40, intensity: 'moderate' },
      { minutes: 75, intensity: 'hard' },
    ]);
  });

  it('caps the training part at 1.5 L', () => {
    const training = waterTrainingItems({
      date: today,
      today,
      logged: [logged({ minutes: 150, sessionRpe: 9 }), logged({ minutes: 90, sessionRpe: 8 })],
      planned: [],
      activities: [],
    });
    const target = waterTarget(input({ training }), false);
    expect(target.parts).toContainEqual({
      kind: 'training',
      ml: 1500,
      minutes: 240,
      intensity: 'hard',
    });
  });

  it('reads the intensity from the RPE first, then the profile activity, then moderate (D1)', () => {
    expect([1, 4, 5, 6, 7, 10].map(intensityOfRpe)).toEqual([
      'light',
      'light',
      'moderate',
      'moderate',
      'hard',
      'hard',
    ]);
    const items = waterTrainingItems({
      date: today,
      today,
      logged: [logged({ sessionRpe: 3 }), logged(), logged({ kind: 'sport' })],
      planned: [],
      activities: [strength],
    });
    expect(items.map((i) => i.intensity)).toEqual(['light', 'hard', 'moderate']);
  });

  it('a past day counts only what was logged: a plan not done does not count (D5)', () => {
    const items = waterTrainingItems({
      date: '2026-12-12',
      today,
      logged: [],
      planned: [planned({ localDate: '2026-12-12' })],
      activities: [],
    });
    expect(items).toEqual([]);
  });

  it('counts the planned ones of a future day', () => {
    const items = waterTrainingItems({
      date: '2026-12-15',
      today,
      logged: [],
      planned: [planned({ localDate: '2026-12-15' })],
      activities: [],
    });
    expect(items).toEqual([{ minutes: 40, intensity: 'moderate' }]);
  });
});

describe('own target and no target (spec 023 AC3)', () => {
  it('the own target is the target, with source custom and no parts', () => {
    expect(waterTarget(input({ ownTargetMl: 2500, noTargetReason: 'pregnancy' }), true)).toEqual({
      source: 'custom',
      ml: 2500,
      parts: [],
      noTargetReason: null,
      formulaVersion: 'water-v1',
    });
  });

  it('medical_condition or pregnancy without an own target: no number', () => {
    for (const reason of ['medical_condition', 'pregnancy'] as const) {
      const target = waterTarget(input({ noTargetReason: reason }), false);
      expect(target).toMatchObject({ source: 'none', ml: null, parts: [], noTargetReason: reason });
    }
  });

  it('pregnancy wins the line over medical_condition; other flags change nothing', () => {
    expect(waterNoTargetReason(['medical_condition', 'pregnancy'])).toBe('pregnancy');
    expect(waterNoTargetReason(['medical_condition'])).toBe('medical_condition');
    expect(waterNoTargetReason(['teen_limited', 'ed_soft_stop', 'low_bmi'])).toBeNull();
  });
});

describe('waterTargetInput (spec 023 Assumptions)', () => {
  const profile = {
    sex: 'male' as const,
    weightKg: 80,
    jobActivity: 'physical' as const,
    plannedActivities: [],
    safetyFlags: [],
  };
  // 2026-12-14 is a Monday.
  const base = {
    profile,
    week: { workBlocks: [{ weekday: 1, startMinute: 480, endMinute: 960 }] },
    checkin: null,
    ownTargetMl: null,
    today: '2026-12-14',
    logged: [],
    planned: [],
  };

  it('counts the physical job on a work day of the typical week only', () => {
    expect(waterTargetInput({ ...base, date: '2026-12-14' }).physicalWorkDay).toBe(true);
    expect(waterTargetInput({ ...base, date: '2026-12-13' }).physicalWorkDay).toBe(false);
  });

  it('counts a working shift told in the check-in', () => {
    const shift = waterTargetInput({
      ...base,
      week: { workBlocks: [] },
      checkin: {
        localDate: '2026-12-14',
        workShift: 'night',
        shiftStartMinute: 1320,
        shiftEndMinute: 360,
      },
      date: '2026-12-14',
    });
    expect(shift.physicalWorkDay).toBe(true);
  });

  it('does not count a job that is not physical', () => {
    const office = waterTargetInput({
      ...base,
      profile: { ...profile, jobActivity: 'sedentary' },
      date: '2026-12-14',
    });
    expect(office.physicalWorkDay).toBe(false);
  });

  it('carries the own target and the no-target reason', () => {
    const own = waterTargetInput({
      ...base,
      profile: { ...profile, safetyFlags: ['medical_condition'] },
      ownTargetMl: 1500,
      date: '2026-12-14',
    });
    expect(own).toMatchObject({ ownTargetMl: 1500, noTargetReason: 'medical_condition' });
  });
});
