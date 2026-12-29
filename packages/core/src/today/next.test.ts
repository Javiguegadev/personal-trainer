import type { PlannedActivity, PlannedWorkout, ProgramSession, Workout } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { nextTrainingToday } from './next';

const MONDAY = '2026-12-28';
const gym = {
  kind: 'strength',
  label: null,
  sessionsPerWeek: 1,
  minutesPerSession: 60,
  intensity: 'moderate',
  days: [{ weekday: 1, startMinute: null, isMatch: false }],
} as PlannedActivity;
const session = { id: 's1', name: 'Pierna', exercises: [] } as unknown as ProgramSession;
const planned = { id: 'p1', kind: 'gym', localDate: MONDAY, startMinute: null } as PlannedWorkout;
const done = {
  id: 'w1',
  kind: 'gym',
  importPlatform: null,
  localDate: MONDAY,
  programSessionId: null,
  plannedWorkoutId: null,
} as Workout;

const next = (change: Partial<Parameters<typeof nextTrainingToday>[0]> = {}) =>
  nextTrainingToday({
    today: MONDAY,
    activities: [gym],
    program: { sessions: [session] },
    workouts: [],
    planned: [],
    ...change,
  });

describe('nextTrainingToday (spec 039 AC5)', () => {
  it('takes the planned session before the typical week', () => {
    expect(next({ planned: [planned] })).toEqual({ type: 'planned', planned });
    expect(
      next({ planned: [planned], workouts: [{ ...done, plannedWorkoutId: 'p1' }] }),
    ).toBeNull();
  });

  it('takes the routine on its gym day, or the activity without a routine', () => {
    expect(next()).toEqual({ type: 'routine', session });
    expect(next({ program: null })).toMatchObject({ type: 'activity', slot: { kind: 'strength' } });
  });

  it('takes a workout of the same kind as done, linked or imported, and not another kind', () => {
    const imported = { ...done, kind: 'other', importPlatform: 'apple_health' } as Workout;
    const walk = { ...done, kind: 'cardio', importPlatform: 'apple_health' } as Workout;
    for (const list of [[], [planned]]) {
      expect(next({ planned: list, workouts: [done] })).toBeNull();
      expect(next({ planned: list, workouts: [imported] })).toBeNull();
      expect(next({ planned: list, workouts: [walk] })).not.toBeNull();
    }
  });

  it('has nothing on another day, after a workout, or for an activity without days', () => {
    expect(next({ today: '2026-12-29' })).toBeNull();
    expect(next({ workouts: [done] })).toBeNull();
    expect(next({ activities: [{ ...gym, days: [] }] })).toBeNull();
  });
});
