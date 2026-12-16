import type {
  ExerciseStats,
  PersonalBests,
  StrengthLiftStanding,
  StrengthStandingResponse,
  Workout,
  WorkoutSet,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { NO_BESTS } from './bests';
import {
  liveCelebration,
  recordCelebration,
  standingWithRecord,
  workoutRecords,
  type DeviceContext,
} from './celebration';
import {
  newLiveExercise,
  sessionReducer,
  startSession,
  type LiveSession,
  type SessionAction,
} from './session';
import { tablePercentile } from './standing';

const BENCH = '00000000-0000-4000-8000-000000000001';
const SQUAT = '00000000-0000-4000-8000-000000000002';
const CURL = '00000000-0000-4000-8000-000000000003';
const PLANK = '00000000-0000-4000-8000-000000000004';

const set = (weightKg: number | null, reps: number | null, setNumber = 1): WorkoutSet => ({
  reps,
  weightKg,
  durationS: null,
  distanceM: null,
  restS: null,
  setNumber,
});

const bests = (heaviestKg: number, oneRepMaxKg: number): PersonalBests => ({
  ...NO_BESTS,
  heaviestKg: { value: heaviestKg, localDate: '2026-11-01' },
  oneRepMaxKg: { value: oneRepMaxKg, localDate: '2026-11-01' },
});

/** Bench: 1.0 → 40 %, 1.25 → 64 %, 1.5 → 85 %; squat at 70 %. */
const benchLift: StrengthLiftStanding = {
  exerciseId: BENCH,
  name: 'Press de banca',
  bestE1rmKg: 80,
  bestDate: '2026-11-01',
  bestSet: { weightKg: 80, reps: 1 },
  bodyWeightKg: 80,
  ratio: 1,
  percentile: { value: 40, bound: 'exact' },
  approximate: false,
  anchor: null,
  league: 'gold',
  maxRatio: 2.4,
  cohort: { n: 0, appWeight: 0 },
  table: [
    { ratio: 0.6, percentile: 5 },
    { ratio: 1, percentile: 40 },
    { ratio: 1.25, percentile: 64 },
    { ratio: 1.5, percentile: 85 },
    { ratio: 1.6, percentile: 95 },
  ],
  reason: null,
  implausibleSet: false,
};

const squatLift: StrengthLiftStanding = {
  ...benchLift,
  exerciseId: SQUAT,
  name: 'Sentadilla',
  percentile: { value: 70, bound: 'exact' },
  league: 'platinum',
};

const standing: StrengthStandingResponse = {
  status: 'on',
  comparison: { enabled: true, group: null },
  group: 'male',
  overall: { league: 'gold', percentile: 55, exerciseIds: [SQUAT, BENCH] },
  lifts: [squatLift, benchLift],
  computedAt: '2026-12-14T08:00:00.000Z',
};

const context: DeviceContext = {
  today: '2026-12-14',
  profile: { sex: 'male', birthDate: '1995-03-01', safetyFlags: [], heightCm: 180 },
  bodyWeightKg: 80,
};

describe('recordCelebration (AC1–AC3, AC5)', () => {
  const base = {
    exerciseId: BENCH,
    tracking: 'weight_reps' as const,
    before: bests(80, 80),
    standing,
    celebrated: new Set<string>(),
    context,
  };

  it('celebrates a heavier weight with the old value (AC1)', () => {
    const celebration = recordCelebration({ ...base, set: set(82.5, 1) });
    expect(celebration?.records).toEqual([
      { kind: 'heaviestKg', value: 82.5, previous: 80 },
      { kind: 'oneRepMaxKg', value: 82.5, previous: 80 },
    ]);
  });

  it('celebrates a better estimated 1RM with a lighter weight (AC1)', () => {
    const celebration = recordCelebration({ ...base, set: set(75, 5) });
    // 75 × (1 + 5/30) = 87.5.
    expect(celebration?.records).toEqual([{ kind: 'oneRepMaxKg', value: 87.5, previous: 80 }]);
  });

  it('celebrates nothing on a tie, a first time or a second record of the session (AC2)', () => {
    expect(recordCelebration({ ...base, set: set(80, 1) })).toBeNull();
    expect(recordCelebration({ ...base, before: NO_BESTS, set: set(100, 1) })).toBeNull();
    expect(
      recordCelebration({ ...base, set: set(90, 1), celebrated: new Set([BENCH]) }),
    ).toBeNull();
  });

  it('celebrates weight exercises only', () => {
    expect(
      recordCelebration({
        ...base,
        exerciseId: PLANK,
        tracking: 'duration',
        before: { ...NO_BESTS, longestS: { value: 60, localDate: '2026-11-01' } },
        set: { ...set(null, null), durationS: 90 },
      }),
    ).toBeNull();
  });

  it('adds the new percentile from the cached table (AC3, AC15)', () => {
    // 100 kg at 80 kg: 1.25 × body weight → 64 %.
    expect(recordCelebration({ ...base, set: set(100, 1) })).toMatchObject({
      percentile: { value: 64, bound: 'exact' },
      group: 'male',
      approximate: false,
    });
  });

  it('adds a league rise of the lift and of "Tu liga" (AC3)', () => {
    // 1.25 → 64 %: Oro → Platino; "Tu liga" (70 + 64) / 2 = 67: Oro → Platino.
    expect(recordCelebration({ ...base, set: set(100, 1) })?.rise).toEqual({
      lift: 'platinum',
      overall: 'platinum',
    });
    // 82.5 kg: 1.03 → 43 %, still Oro: no rise.
    expect(recordCelebration({ ...base, set: set(82.5, 1) })?.rise).toEqual({
      lift: null,
      overall: null,
    });
  });

  it('keeps the current percentile when the set does not raise the ranking', () => {
    // 11 reps beat the 1RM record but the ranking reads 1–10 reps.
    const celebration = recordCelebration({ ...base, set: set(70, 11) });
    expect(celebration?.records).toEqual([{ kind: 'oneRepMaxKg', value: 95.5, previous: 80 }]);
    expect(celebration?.percentile).toEqual({ value: 40, bound: 'exact' });
    expect(celebration?.rise).toEqual({ lift: null, overall: null });
  });

  it('never announces a drop: a heavier body weight lowers the ratio, no line (Assumptions)', () => {
    // 85 kg at 95 kg of body weight: 0.89 → below 40 %.
    const celebration = recordCelebration({
      ...base,
      set: set(85, 1),
      context: { ...context, bodyWeightKg: 95 },
    });
    expect(celebration?.records).toHaveLength(2);
    expect(celebration?.percentile).toBeNull();
    expect(celebration?.rise).toEqual({ lift: null, overall: null });
  });

  it('gives no percentile line and no rise to a record that is not plausible (Safety, M1)', () => {
    const celebration = recordCelebration({ ...base, set: set(250, 1) });
    expect(celebration?.records).toHaveLength(2);
    expect(celebration?.percentile).toBeNull();
    expect(celebration?.rise).toEqual({ lift: null, overall: null });
  });

  it('keeps the record but no percentile without comparisons (AC5)', () => {
    for (const status of ['ed_soft_stop', 'teen', 'low_bmi', 'pregnancy', 'off'] as const) {
      const celebration = recordCelebration({
        ...base,
        standing: { ...standing, status, lifts: [], overall: null, group: null },
        set: set(100, 1),
      });
      expect(celebration?.records).toHaveLength(2);
      expect(celebration?.percentile).toBeNull();
      expect(celebration?.group).toBeNull();
    }
    expect(recordCelebration({ ...base, standing: null, set: set(100, 1) })?.percentile).toBeNull();
  });

  it('reads the cached profile again: a flag or a low weight since the standing hides it (M3)', () => {
    const flagged = recordCelebration({
      ...base,
      context: { ...context, profile: { ...context.profile, safetyFlags: ['ed_soft_stop'] } },
      set: set(100, 1),
    });
    expect(flagged?.percentile).toBeNull();
    expect(flagged?.rise).toEqual({ lift: null, overall: null });
    // 60 kg at 1.80 m: BMI 18.5. The ratio would rise (100 / 60), but nothing is shown.
    const light = recordCelebration({
      ...base,
      context: { ...context, bodyWeightKg: 60 },
      set: set(100, 1),
    });
    expect(light?.percentile).toBeNull();
    expect(light?.rise).toEqual({ lift: null, overall: null });
  });

  it('says approximate for a derived lift (AC10)', () => {
    const celebration = recordCelebration({
      ...base,
      standing: { ...standing, lifts: [{ ...benchLift, approximate: true }] },
      set: set(100, 1),
    });
    expect(celebration?.approximate).toBe(true);
  });
});

describe('standingWithRecord (AC15)', () => {
  const record = { exerciseId: BENCH, set: set(100, 1) };

  it('updates the lift, its league and "Tu liga" on the device', () => {
    const next = standingWithRecord(standing, record, context);
    const bench = next.lifts.find((l) => l.exerciseId === BENCH)!;
    expect(bench).toMatchObject({
      bestE1rmKg: 100,
      bestDate: '2026-12-14',
      bestSet: { weightKg: 100, reps: 1 },
      bodyWeightKg: 80,
      ratio: 1.25,
      percentile: tablePercentile(1.25, benchLift.table!),
      league: 'platinum',
    });
    expect(next.overall).toEqual({
      league: 'platinum',
      percentile: 67,
      exerciseIds: [SQUAT, BENCH],
    });
    // Still sorted: squat 70, bench 64.
    expect(next.lifts.map((l) => l.exerciseId)).toEqual([SQUAT, BENCH]);
  });

  it('follows the server when a better 1RM gives a lower ratio (a heavier body weight)', () => {
    const next = standingWithRecord(
      standing,
      { exerciseId: BENCH, set: set(85, 1) },
      {
        ...context,
        bodyWeightKg: 95,
      },
    );
    expect(next.lifts.find((l) => l.exerciseId === BENCH)).toMatchObject({
      bestE1rmKg: 85,
      ratio: 0.89,
    });
  });

  it('changes nothing when the ranking does not rise or comparisons are off', () => {
    expect(standingWithRecord(standing, { ...record, set: set(80, 1) }, context)).toBe(standing);
    expect(standingWithRecord(standing, { ...record, set: set(70, 11) }, context)).toBe(standing);
    expect(standingWithRecord(standing, { ...record, exerciseId: CURL }, context)).toBe(standing);
    const off = { ...standing, status: 'off' as const, lifts: [], overall: null };
    expect(standingWithRecord(off, record, context)).toBe(off);
  });

  it('ranks by the estimated 1RM: a lower body weight alone raises nothing (M2)', () => {
    // 78 kg is below the 80 kg best, even if 78 / 70 (1.11) is above the cached 1.0.
    expect(
      standingWithRecord(
        standing,
        { ...record, set: set(78, 1) },
        { ...context, bodyWeightKg: 70 },
      ),
    ).toBe(standing);
  });

  it('leaves the standing as it was after a set that is not plausible (M1)', () => {
    expect(standingWithRecord(standing, { ...record, set: set(250, 1) }, context)).toBe(standing);
  });
});

describe('workoutRecords (AC4)', () => {
  const workout = (exercises: Workout['exercises']): Workout => ({
    id: '00000000-0000-4000-8000-0000000000aa',
    localDate: '2026-12-14',
    kind: 'gym',
    activity: null,
    name: null,
    startedAt: '2026-12-14T18:00:00.000Z',
    minutes: 60,
    sessionRpe: null,
    inputMethod: 'manual',
    programSessionId: null,
    plannedWorkoutId: null,
    importPlatform: null,
    originName: null,
    exercises,
    recordedAt: '2026-12-14T19:00:00.000Z',
  });
  const stats = (exerciseId: string, b: PersonalBests): ExerciseStats => ({
    exerciseId,
    last: { workoutId: '00000000-0000-4000-8000-0000000000bb', localDate: '2026-11-01', sets: [] },
    bests: b,
    lastDoneAt: '2026-11-01T18:00:00.000Z',
  });

  it('lists one record per exercise, the weight first, in the workout order', () => {
    const records = workoutRecords(
      [stats(BENCH, bests(80, 80)), stats(SQUAT, bests(100, 120)), stats(CURL, bests(40, 45))],
      [
        workout([
          { exerciseId: SQUAT, label: 'Sentadilla', tracking: 'weight_reps', sets: [set(100, 8)] },
          {
            exerciseId: BENCH,
            label: 'Press de banca',
            tracking: 'weight_reps',
            sets: [set(82.5, 1), set(85, 1, 2)],
          },
          { exerciseId: CURL, label: 'Curl', tracking: 'weight_reps', sets: [set(40, 8)] },
        ]),
      ],
    );
    // Squat: 100 × 8 → 126.5 (1RM); bench: 85 kg (weight); curl: a tie on the weight, 40 × 8 → 50.5.
    expect(records).toEqual([
      { exerciseId: SQUAT, label: 'Sentadilla', kind: 'oneRepMaxKg', value: 126.5 },
      { exerciseId: BENCH, label: 'Press de banca', kind: 'heaviestKg', value: 85 },
      { exerciseId: CURL, label: 'Curl', kind: 'oneRepMaxKg', value: 50.5 },
    ]);
  });

  it('makes one record of an exercise on several cards or in several workouts', () => {
    const records = workoutRecords(
      [stats(BENCH, bests(80, 80)), stats(SQUAT, bests(100, 120))],
      [
        workout([
          {
            exerciseId: BENCH,
            label: 'Press de banca',
            tracking: 'weight_reps',
            sets: [set(70, 12)],
          },
          { exerciseId: SQUAT, label: 'Sentadilla', tracking: 'weight_reps', sets: [set(90, 5)] },
          {
            exerciseId: BENCH,
            label: 'Press de banca',
            tracking: 'weight_reps',
            sets: [set(82.5, 1)],
          },
        ]),
        workout([
          { exerciseId: SQUAT, label: 'Sentadilla', tracking: 'weight_reps', sets: [set(105, 3)] },
        ]),
      ],
    );
    // Bench: 70 × 12 → 98 (1RM) on the first card, 82.5 kg (weight) on the second: the weight wins.
    expect(records).toEqual([
      { exerciseId: BENCH, label: 'Press de banca', kind: 'heaviestKg', value: 82.5 },
      { exerciseId: SQUAT, label: 'Sentadilla', kind: 'heaviestKg', value: 105 },
    ]);
  });

  it('lists nothing for a first time, a tie or an exercise that is not a weight one', () => {
    expect(
      workoutRecords(
        [stats(BENCH, bests(80, 80))],
        [
          workout([
            {
              exerciseId: BENCH,
              label: 'Press de banca',
              tracking: 'weight_reps',
              sets: [set(80, 1)],
            },
            {
              exerciseId: SQUAT,
              label: 'Sentadilla',
              tracking: 'weight_reps',
              sets: [set(200, 1)],
            },
            { exerciseId: null, label: 'Borrado', tracking: 'weight_reps', sets: [set(200, 1)] },
            {
              exerciseId: PLANK,
              label: 'Plancha',
              tracking: 'duration',
              sets: [{ ...set(null, null), durationS: 600 }],
            },
          ]),
        ],
      ),
    ).toEqual([]);
  });
});

describe('liveCelebration (AC1, AC2)', () => {
  const benchStats: ExerciseStats = {
    exerciseId: BENCH,
    last: { workoutId: 'w0', localDate: '2026-11-01', sets: [set(80, 1, 1), set(80, 1, 2)] },
    bests: bests(80, 80),
    lastDoneAt: '2026-11-01T18:00:00.000Z',
  };
  const benchCard = { id: BENCH, label: 'Press de banca', tracking: 'weight_reps' as const };
  const T0 = '2026-12-14T18:00:00.000Z';

  function liveSession(
    stats: ExerciseStats | null = benchStats,
    cards = 1,
    mode: 'live' | 'manual' = 'live',
  ): LiveSession {
    let n = 0;
    const newId = () => `id-${++n}`;
    const session = startSession({ id: 'w1', localDate: '2026-12-14', startedAt: T0, mode });
    return sessionReducer(session, {
      type: 'addExercises',
      exercises: Array.from({ length: cards }, () =>
        newLiveExercise({ exercise: benchCard, stats, newId }),
      ),
    });
  }

  /** Completes set `index` of card `card` with these values. */
  function complete(session: LiveSession, card: number, index: number, kg: number, reps = 1) {
    const { uid, sets } = session.exercises[card]!;
    const setId = sets[index]!.id;
    const actions: SessionAction[] = [
      { type: 'updateSet', uid, setId, values: { weightKg: kg, reps } },
      { type: 'completeSet', uid, setId, at: T0 },
    ];
    const next = actions.reduce(sessionReducer, session);
    return { session: next, uid, setId };
  }

  const celebrate = (done: { session: LiveSession; uid: string; setId: string }) =>
    liveCelebration({ ...done, standing, context });

  it('celebrates a set that beats the bests before the session, with the cached standing (AC1, AC3)', () => {
    const celebration = celebrate(complete(liveSession(), 0, 0, 100));
    expect(celebration?.exerciseId).toBe(BENCH);
    expect(celebration?.records).toEqual([
      { kind: 'heaviestKg', value: 100, previous: 80 },
      { kind: 'oneRepMaxKg', value: 100, previous: 80 },
    ]);
    // 100 / 80 = 1.25 → 64 %, from gold to platinum.
    expect(celebration?.percentile).toEqual({ value: 64, bound: 'exact' });
    expect(celebration?.rise.lift).toBe('platinum');
  });

  it('compares with the sets of the session completed before it', () => {
    const first = complete(liveSession(), 0, 0, 80);
    expect(celebrate(first)).toBeNull();
    const second = complete(first.session, 0, 1, 82.5);
    expect(celebrate(second)?.records[0]).toEqual({
      kind: 'heaviestKg',
      value: 82.5,
      previous: 80,
    });
  });

  it('celebrates once per exercise and session, on any of its cards (AC2)', () => {
    const first = complete(liveSession(benchStats, 2), 0, 0, 82.5);
    expect(celebrate(first)).not.toBeNull();
    const marked = sessionReducer(first.session, { type: 'markCelebrated', exerciseId: BENCH });
    expect(marked.celebrated).toEqual([BENCH]);
    // Marking twice changes nothing.
    expect(sessionReducer(marked, { type: 'markCelebrated', exerciseId: BENCH })).toBe(marked);
    expect(celebrate(complete(marked, 0, 1, 90))).toBeNull();
    expect(celebrate(complete(marked, 1, 0, 95))).toBeNull();
  });

  it('celebrates nothing for an exercise never done before, even after a heavier set (AC2)', () => {
    const first = complete(liveSession(null), 0, 0, 60);
    const second = complete(first.session, 0, 1, 70);
    expect(celebrate(second)).toBeNull();
  });

  it('celebrates only in a live session, and only a completed set', () => {
    expect(celebrate(complete(liveSession(benchStats, 1, 'manual'), 0, 0, 100))).toBeNull();
    const session = liveSession();
    const { uid, sets } = session.exercises[0]!;
    expect(celebrate({ session, uid, setId: sets[0]!.id })).toBeNull();
    expect(celebrate({ session, uid: 'gone', setId: sets[0]!.id })).toBeNull();
  });
});
