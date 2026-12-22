import {
  ADAPTATION_RULES,
  AdaptationChangeSchema,
  type ExerciseStats,
  type ExerciseTracking,
  type Program,
  type ProgramExercise,
  type TrainingAdaptation,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { CheckinPoint } from '../checkin/checkin';
import { addDays } from '../dates';
import {
  adaptationToShow,
  adaptationWeek,
  applyAdaptation,
  canApplyChange,
  changeFits,
  defaultChangeIds,
  swapCandidates,
  trainingAdaptation,
  undoAdaptation,
  type AdaptationFacts,
  type AdaptationWorkout,
  type TrainingAdaptationInput,
} from './adaptation';
import { NO_BESTS } from './bests';
import type { ProgramCatalogEntry } from './injury';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Monday; the reviewed week is 14–20 December 2026 and the window starts on 23 November. */
const TODAY = '2026-12-21';
const WEEK = '2026-12-14';
const NOW = '2026-12-21T09:00:00.000Z';

const entry = (n: number, over: Partial<ProgramCatalogEntry> = {}): ProgramCatalogEntry => ({
  id: uuid(n),
  key: `ex-${n}`,
  origin: 'catalog',
  nameEs: `Ejercicio ${n}`,
  nameEn: `Exercise ${n}`,
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas: ['shoulder'],
  ...over,
});
const CATALOG = [
  entry(1, { secondaryMuscles: ['triceps'] }),
  entry(2, { primaryMuscles: ['quads'], loadAreas: ['knee'] }),
  entry(3, { tracking: 'duration', primaryMuscles: ['core'], equipment: [], loadAreas: [] }),
  entry(4, { tracking: 'reps', equipment: ['bodyweight'] }),
  entry(5, { equipment: ['dumbbell'], secondaryMuscles: ['triceps'], loadAreas: [] }),
  entry(6, { equipment: ['machine'], loadAreas: [] }),
];

const item = (n: number, over: Partial<ProgramExercise> = {}): ProgramExercise => ({
  exerciseId: uuid(n),
  label: `Ejercicio ${n}`,
  tracking: 'weight_reps',
  sets: 3,
  repsMin: 8,
  repsMax: 12,
  durationS: null,
  restS: 120,
  ...over,
});
const plank = item(3, { tracking: 'duration', repsMin: null, repsMax: null, durationS: 30 });
const SESSION = uuid(900);
const OTHER_SESSION = uuid(901);
const program = (...exercises: ProgramExercise[]): Program => ({
  id: uuid(800),
  name: 'Mi rutina',
  origin: 'user',
  templateKey: null,
  aiJobId: null,
  sessions: [{ id: SESSION, name: 'Rutina A', exercises }],
  recordedAt: '2026-11-01T10:00:00.000Z',
});

interface Log {
  tracking?: ExerciseTracking;
  sets: [kg: number | null, amount: number][];
}
const done = (
  localDate: string,
  exercises: Record<number, Log>,
  over: Partial<AdaptationWorkout> = {},
): AdaptationWorkout => ({
  localDate,
  startedAt: `${localDate}T17:00:00.000Z`,
  kind: 'gym',
  sessionRpe: null,
  programSessionId: SESSION,
  exercises: Object.entries(exercises).map(([n, log]) => {
    const tracking = log.tracking ?? 'weight_reps';
    return {
      exerciseId: uuid(Number(n)),
      label: `Ejercicio ${n}`,
      tracking,
      sets: log.sets.map(([weightKg, amount], i) => ({
        setNumber: i + 1,
        weightKg,
        reps: tracking === 'duration' ? null : amount,
        durationS: tracking === 'duration' ? amount : null,
        distanceM: null,
        restS: null,
      })),
    };
  }),
  ...over,
});
const three = (kg: number | null, amount: number): Log => ({
  sets: [
    [kg, amount],
    [kg, amount],
    [kg, amount],
  ],
});
/** Two sessions a week (Tuesday and Friday) over the four weeks, oldest first. */
const DAYS = [0, 1, 2, 3].flatMap((w) => [1, 4].map((d) => addDays('2026-11-23', 7 * w + d)));
const history = (log: (i: number) => Record<number, Log>, over: Partial<AdaptationWorkout> = {}) =>
  DAYS.map((date, i) => done(date, log(i), over));

const PROFILE: TrainingAdaptationInput['profile'] = {
  birthDate: '1990-05-05',
  safetyFlags: [],
  units: 'metric',
  plannedActivities: [],
  injuryAreas: [],
  equipmentAccess: 'full_gym',
  trainingExperience: 'intermediate',
};
const propose = (over: Partial<TrainingAdaptationInput> = {}) =>
  trainingAdaptation({
    weekStart: WEEK,
    today: TODAY,
    profile: PROFILE,
    program: program(item(1)),
    workouts: [],
    checkins: [],
    catalog: CATALOG,
    plannedSessions: 0,
    deloads: [],
    previous: null,
    locale: 'es',
    ...over,
  });
const tiredDays = (n: number): CheckinPoint[] =>
  Array.from({ length: n }, (_, i) => ({
    localDate: addDays(WEEK, i),
    sleepMinutes: i % 2 === 0 ? 300 : null,
    stress: i % 2 === 0 ? null : 'high',
    workShift: null,
    shiftStartMinute: null,
    shiftEndMinute: null,
  }));

/** 12, 12, 12 at 60 kg in the last sessions, after a slow climb. */
const atTop = history((i) => ({ 1: three(60, Math.min(12, 6 + i)) }));

describe('trainingAdaptation: when (spec 031 AC1, AC15)', () => {
  it('reviews the last complete week', () => {
    expect(adaptationWeek('2026-12-21')).toBe('2026-12-14');
    expect(adaptationWeek('2026-12-27')).toBe('2026-12-14');
    expect(adaptationWeek('2026-12-28')).toBe('2026-12-21');
  });

  it('needs three sessions of the routine in the last 14 days', () => {
    expect(propose({ workouts: atTop.slice(-3) })).not.toBeNull();
    expect(propose({ workouts: atTop.slice(-2) })).toBeNull();
    const free = atTop.map((w) => ({ ...w, programSessionId: null }));
    expect(propose({ workouts: free })).toBeNull();
  });

  it('gives nothing with a pregnancy or an eating-disorder signal', () => {
    for (const flag of ['pregnancy', 'ed_soft_stop'] as const) {
      expect(propose({ workouts: atTop, profile: { ...PROFILE, safetyFlags: [flag] } })).toBeNull();
    }
  });

  it('is deterministic whatever the order of the logs, and gives valid changes', () => {
    const a = propose({ workouts: atTop });
    expect(propose({ workouts: [...atTop].reverse() })).toEqual(a);
    expect(a!.rulesVersion).toBe(ADAPTATION_RULES.version);
    for (const change of a!.changes) expect(AdaptationChangeSchema.parse(change)).toEqual(change);
  });
});

describe('trainingAdaptation: raises (AC2, AC4)', () => {
  it('raises one step after two sessions at the top, from the bottom of the range', () => {
    expect(propose({ workouts: atTop })).toMatchObject({
      status: 'proposed',
      reasons: [],
      changes: [
        {
          kind: 'raise_weight',
          id: uuid(1),
          sessions: 2,
          range: { min: 8, max: 12 },
          fromKg: 60,
          toKg: 62.5,
          reps: 8,
        },
      ],
    });
  });

  it('does not raise after one session, a missed set or a hard session', () => {
    const last = (sets: Log['sets'], over: Partial<AdaptationWorkout> = {}) =>
      propose({ workouts: [...atTop.slice(0, -1), done(DAYS[7]!, { 1: { sets } }, over)] })!
        .changes;
    const top = three(60, 12).sets;
    expect(last(top)).toHaveLength(1);
    expect(last([...top.slice(1), [60, 11]])).toEqual([]);
    expect(last(top, { sessionRpe: 9 })).toEqual([]);
    expect(last(top, { sessionRpe: 8 })).toHaveLength(1);
  });

  it('skips a session with fewer sets than the routine asks (a lighter day)', () => {
    const all = history(() => ({ 1: three(60, 12) }));
    const short = done(DAYS[7]!, { 1: { sets: three(60, 5).sets.slice(1) } });
    const change = propose({ workouts: [...all.slice(0, -1), short] })!.changes[0];
    expect(change).toMatchObject({ kind: 'raise_weight', fromKg: 60 });
  });

  it('ignores the warm-up sets and a weight typed ten times too big', () => {
    const warm = history(() => ({ 1: { sets: [[30, 12], ...three(60, 12).sets] } }));
    expect(propose({ workouts: warm })!.changes[0]).toMatchObject({ fromKg: 60, toKg: 62.5 });
    const typo = [...warm.slice(0, -1), done(DAYS[7]!, { 1: three(600, 12) })];
    expect(propose({ workouts: typo })!.changes[0]).toMatchObject({ fromKg: 60, toKg: 62.5 });
  });

  it('finds the working sets behind many warm-up sets', () => {
    const warm = history(() => ({
      1: {
        sets: [
          [40, 12],
          [40, 12],
          [40, 12],
          [100, 12],
          [100, 12],
        ],
      },
    }));
    const result = propose({ program: program(item(1, { sets: 2 })), workouts: warm });
    expect(result!.changes[0]).toMatchObject({ fromKg: 100, toKg: 102.5 });
  });

  it('raises the reps when one step is over 10 % (light dumbbells), up to 20', () => {
    const light = history(() => ({ 1: three(8, 12) }));
    expect(propose({ workouts: light })!.changes).toEqual([
      {
        kind: 'raise_reps',
        id: uuid(1),
        label: 'Ejercicio 1',
        sessions: 2,
        from: { min: 8, max: 12 },
        to: { min: 10, max: 14 },
      },
    ]);
    const high = propose({
      program: program(item(1, { repsMin: 15, repsMax: 19 })),
      workouts: history(() => ({ 1: three(8, 19) })),
    });
    expect(high!.changes[0]).toMatchObject({ to: { min: 16, max: 20 } });
  });

  it('raises reps without weight and the time of a hold, up to 120 s', () => {
    const body = propose({
      program: program(item(4, { tracking: 'reps' }), plank),
      workouts: history(() => ({
        4: { ...three(null, 12), tracking: 'reps' },
        3: { ...three(null, 35), tracking: 'duration' },
      })),
    });
    expect(body!.changes).toMatchObject([
      { kind: 'raise_reps', to: { min: 10, max: 14 } },
      { kind: 'raise_time', fromS: 30, toS: 40 },
    ]);
    const longest = propose({
      program: program({ ...plank, durationS: 120 }),
      workouts: DAYS.slice(-3).map((d) =>
        done(d, { 3: { ...three(null, 120), tracking: 'duration' } }),
      ),
    });
    expect(longest!.changes).toEqual([]);
  });

  it('steps 5 lb in imperial units, stored in kg', () => {
    const change = propose({
      profile: { ...PROFILE, units: 'imperial' },
      workouts: history(() => ({ 1: three(61.23, 12) })),
    })!.changes[0];
    expect(change).toMatchObject({ kind: 'raise_weight', fromKg: 61.23, toKg: 63.5 });
  });

  it('never goes up over 10 %, whatever the weight', () => {
    for (let kg = 2.5; kg <= 200; kg += 2.5) {
      const change = propose({ workouts: history(() => ({ 1: three(kg, 12) })) })!.changes[0]!;
      // 25 kg and one step more is exactly 10 %
      expect(change.kind).toBe(kg >= 25 ? 'raise_weight' : 'raise_reps');
      if (change.kind === 'raise_weight') {
        expect(change.toKg / change.fromKg).toBeLessThanOrEqual(1.1 + 1e-9);
      }
    }
    const pounds = propose({
      profile: { ...PROFILE, units: 'imperial' },
      workouts: history(() => ({ 1: three(22.68, 12) })),
    });
    expect(pounds!.changes[0]).toMatchObject({ kind: 'raise_weight', toKg: 24.95 });
  });

  it('takes a full step from a weight off the grid', () => {
    const from = (kg: number) => propose({ workouts: history(() => ({ 1: three(kg, 12) })) })!;
    expect(from(12).changes[0]!.kind).toBe('raise_reps');
    expect(from(42).changes[0]).toMatchObject({ kind: 'raise_weight', toKg: 45 });
  });

  it('raises the reps of a cautious profile first while its range starts under 6', () => {
    const low = item(1, { repsMin: 3, repsMax: 8 });
    const reps = (over: Partial<typeof PROFILE>) =>
      propose({
        program: program(low),
        profile: { ...PROFILE, ...over },
        workouts: history(() => ({ 1: three(100, 8) })),
      })!.changes[0];
    expect(reps({})).toMatchObject({ reps: 4 });
    const first = { kind: 'raise_reps', to: { min: 5, max: 10 } };
    expect(reps({ trainingExperience: 'beginner' })).toMatchObject(first);
    expect(reps({ birthDate: '1955-01-01' })).toMatchObject(first);
  });

  it('waits for a change accepted and not done yet', () => {
    const next = { weightKg: 62.5, reps: 8, durationS: null, setAt: '2026-12-20T10:00:00.000Z' };
    expect(propose({ program: program(item(1, { next })), workouts: atTop })!.changes).toEqual([]);
    const used = { ...next, setAt: '2026-12-10T10:00:00.000Z' };
    expect(
      propose({ program: program(item(1, { next: used })), workouts: atTop })!.changes,
    ).toHaveLength(1);
  });

  it('reads an exercise in two sessions once, and leaves it when their ranges differ', () => {
    const two = (second: ProgramExercise): Program => {
      const p = program(item(1));
      return {
        ...p,
        sessions: [...p.sessions, { id: OTHER_SESSION, name: 'B', exercises: [second] }],
      };
    };
    expect(propose({ program: two(item(1, { sets: 4 })), workouts: atTop })!.changes).toHaveLength(
      1,
    );
    expect(propose({ program: two(item(1, { repsMax: 10 })), workouts: atTop })!.changes).toEqual(
      [],
    );
  });
});

describe('trainingAdaptation: blocked raises (AC5)', () => {
  it('holds every raise after 3 tired days, with the reason', () => {
    expect(propose({ workouts: atTop, checkins: tiredDays(2) })!.changes).toHaveLength(1);
    expect(propose({ workouts: atTop, checkins: tiredDays(3) })).toMatchObject({
      status: 'no_change',
      changes: [],
      reasons: ['raises_blocked_sleep_stress'],
      inputs: { tiredDays: 3 },
    });
  });

  it('holds them with a high training load, or an injury without areas', () => {
    const reasons = (flag: 'high_training_load' | 'injury') =>
      propose({ workouts: atTop, profile: { ...PROFILE, safetyFlags: [flag] } })!.reasons;
    expect(reasons('high_training_load')).toEqual(['raises_blocked_training_load']);
    expect(reasons('injury')).toEqual(['raises_blocked_injury']);
  });

  it('holds only the exercises that load an injured area, and the ones of the user', () => {
    const sore = { ...PROFILE, safetyFlags: ['injury' as const], injuryAreas: ['knee' as const] };
    const own = entry(7, { origin: 'user', key: null, loadAreas: [] });
    const result = propose({
      profile: sore,
      catalog: [...CATALOG, own],
      program: program(item(1), item(2), item(7)),
      workouts: history(() => ({ 1: three(60, 12), 2: three(80, 12), 7: three(40, 12) })),
    })!;
    expect(result.changes.map((c) => c.id)).toEqual([uuid(1)]);
    expect(result.reasons).toEqual(['raises_blocked_injury']);
  });

  it('still lowers a load on a tired week', () => {
    const heavy = history(() => ({ 1: three(60, 6) }));
    expect(propose({ workouts: heavy, checkins: tiredDays(3) })!.changes[0]!.kind).toBe(
      'lower_weight',
    );
  });

  it('gives a cautious profile at most 3 raises, and asks for the doctor', () => {
    const items = [1, 2, 5, 6].map((n) => item(n));
    const workouts = history(() => ({
      1: three(60, 12),
      2: three(60, 12),
      5: three(60, 12),
      6: three(60, 12),
    }));
    expect(propose({ program: program(...items), workouts })!.changes).toHaveLength(4);
    const cautious = propose({
      program: program(...items),
      workouts,
      profile: { ...PROFILE, safetyFlags: ['medical_condition'] },
    })!;
    expect(cautious.changes).toHaveLength(3);
    expect(cautious.reasons).toEqual(['ask_doctor']);
  });
});

describe('trainingAdaptation: lower, stall and few sessions (AC2, AC3, AC8)', () => {
  it('takes about 5 % off after two sessions under the range', () => {
    const lower = (kg: number) =>
      propose({ workouts: history(() => ({ 1: three(kg, 6) })) })!.changes[0];
    expect(lower(60)).toMatchObject({ kind: 'lower_weight', fromKg: 60, toKg: 57.5, reps: 8 });
    expect(lower(100)).toMatchObject({ toKg: 95 });
    expect(lower(2.5)?.kind).not.toBe('lower_weight');
  });

  it('asks for the bottom of the range after lowering, also with a cautious profile', () => {
    const older = propose({
      program: program(item(1, { repsMin: 4, repsMax: 6 })),
      profile: { ...PROFILE, birthDate: '1955-01-01' },
      workouts: history(() => ({ 1: three(60, 3) })),
    })!;
    expect(older.changes[0]).toMatchObject({ kind: 'lower_weight', toKg: 57.5, reps: 4 });
  });

  it('gives a lowered load two sessions, and does not call the climb a stall', () => {
    const once = history((i) => ({ 1: i < 7 ? three(60, 6) : three(57.5, 7) }));
    expect(propose({ workouts: once })!.changes).toEqual([]);
    const climb = history((i) => ({ 1: i < 2 ? three(60, 6) : three(57.5, 6 + i / 2) }));
    expect(propose({ workouts: climb })!.changes).toEqual([]);
  });

  it('leaves ramped sets alone at the top or under the range', () => {
    const ramp = (reps: number): Log => ({
      sets: [
        [50, reps],
        [55, reps],
        [60, reps],
      ],
    });
    for (const reps of [12, 5]) {
      expect(propose({ workouts: history(() => ({ 1: ramp(reps) })) })!.changes).toEqual([]);
    }
  });

  it('says nothing of cardio', () => {
    const treadmill = entry(8, { tracking: 'distance_duration', category: 'cardio' });
    const elliptical = entry(9, { tracking: 'duration', category: 'cardio' });
    const timed = { repsMin: null, repsMax: null, durationS: 600 };
    const result = propose({
      catalog: [...CATALOG, treadmill, elliptical],
      program: program(
        item(8, { ...timed, tracking: 'distance_duration' }),
        item(9, { ...timed, tracking: 'duration' }),
      ),
      workouts: history(() => ({
        8: { ...three(null, 600), tracking: 'distance_duration' },
        9: { ...three(null, 600), tracking: 'duration' },
      })),
    })!;
    expect(result.changes).toEqual([]);
  });

  it('offers another exercise after 3 weeks without progress', () => {
    const stall = propose({ workouts: history(() => ({ 1: three(60, 10) })) })!;
    expect(stall.changes).toEqual([
      {
        kind: 'swap',
        id: uuid(1),
        label: 'Ejercicio 1',
        // From 27 November: the newest one 21 days before the last
        sessions: 7,
        candidates: [
          { exerciseId: uuid(5), label: 'Ejercicio 5' },
          { exerciseId: uuid(6), label: 'Ejercicio 6' },
          { exerciseId: uuid(4), label: 'Ejercicio 4' },
        ],
        to: null,
      },
    ]);
  });

  it('is no stall with one better session, or in under 3 weeks', () => {
    const better = history((i) => ({ 1: three(60, i === 5 ? 11 : 10) }));
    expect(propose({ workouts: better })).toMatchObject({ changes: [], reasons: ['on_track'] });
    expect(propose({ workouts: history(() => ({ 1: three(60, 10) })).slice(-5) })!.changes).toEqual(
      [],
    );
  });

  it('only offers exercises for the muscle, the equipment and the areas of the user', () => {
    const ids = (over: Partial<TrainingAdaptationInput['profile']>, p = program(item(1))) =>
      swapCandidates({
        exerciseId: uuid(1),
        program: p,
        catalog: CATALOG,
        profile: { ...PROFILE, ...over },
        locale: 'es',
      }).map((c) => c.exerciseId);
    expect(ids({ equipmentAccess: 'home_dumbbells' })).toEqual([uuid(5), uuid(4)]);
    expect(ids({ injuryAreas: ['shoulder'] })).toEqual([uuid(5), uuid(6)]);
    expect(ids({}, program(item(1), item(5)))).toEqual([uuid(6), uuid(4)]);
    // Unknown equipment: what the routine uses, and none
    expect(ids({ equipmentAccess: null })).toEqual([uuid(4)]);
  });

  it('keeps at most 6 changes and 2 swaps, in routine order', () => {
    const numbers = [11, 12, 13, 14, 15, 16, 17, 18];
    const all = (kg: number, reps: number) =>
      propose({
        program: program(...numbers.map((n) => item(n))),
        workouts: history(() => Object.fromEntries(numbers.map((n) => [n, three(kg, reps)]))),
      })!.changes.map((c) => c.id);
    expect(all(60, 12)).toEqual(numbers.slice(0, 6).map(uuid));
    expect(all(60, 10)).toEqual(numbers.slice(0, 2).map(uuid));
  });

  it('changes nothing with under half of the sessions of three weeks', () => {
    // 3 sessions in the 3 weeks, and one before them
    const few = [DAYS[1]!, DAYS[4]!, DAYS[6]!, DAYS[7]!].map((d) => done(d, { 1: three(60, 12) }));
    expect(propose({ workouts: few, plannedSessions: 9 })).toMatchObject({
      status: 'no_change',
      reasons: ['few_sessions'],
      inputs: { sessionsDone: 3, sessionsExpected: 9 },
    });
    // Somebody who started ten days ago has not missed anything
    expect(propose({ workouts: few.slice(1), plannedSessions: 9 })!.changes).toHaveLength(1);
  });
});

describe('trainingAdaptation: the lighter week (AC2, AC12)', () => {
  /** Hard sessions that went down in the reviewed week. */
  const tired = history((i) => ({ 1: three(60, i < 6 ? 11 : 9) }), { sessionRpe: 9 });

  it('replaces every other change when two signs fire', () => {
    expect(propose({ workouts: tired })).toMatchObject({
      changes: [{ kind: 'deload', id: 'deload' }],
      inputs: { meanRpe: 9, tiredSigns: ['effort', 'performance'] },
    });
    const slept = tired.map((w) => ({ ...w, sessionRpe: 7 }));
    expect(propose({ workouts: slept })!.changes.map((c) => c.kind)).not.toContain('deload');
    expect(propose({ workouts: slept, checkins: tiredDays(4) })!.changes[0]!.kind).toBe('deload');
  });

  it('does not count a lowered load with more reps as worse', () => {
    const lowered = history((i) => ({ 1: three(i < 6 ? 60 : 57.5, i < 6 ? 6 : 9) }), {
      sessionRpe: 9,
    });
    expect(propose({ workouts: lowered })!.inputs.tiredSigns).toEqual(['effort']);
  });

  it('waits 4 weeks after the last one, without raises meanwhile', () => {
    const at = (from: string) => ({ deloads: [{ from, to: addDays(from, 6) }] });
    const soon = propose({ workouts: tired, checkins: tiredDays(4), ...at('2026-11-23') })!;
    expect(soon.changes.map((c) => c.kind)).not.toContain('deload');
    expect(soon.reasons).toEqual(['raises_blocked_tired']);
    expect(propose({ workouts: tired, ...at('2026-11-09') })!.changes[0]!.kind).toBe('deload');
  });

  it('points to a professional when the signs come back twice after one', () => {
    const inputs = propose({ workouts: tired })!.inputs;
    const deloads = [{ from: '2026-11-09', to: '2026-11-15' }];
    const again = propose({
      workouts: tired,
      deloads,
      previous: { weekStart: '2026-12-07', inputs },
    })!;
    expect(again.reasons).toContain('see_professional');
    expect(again.changes.map((c) => c.kind)).not.toContain('deload');
    const first = propose({
      workouts: tired,
      deloads,
      previous: { weekStart: '2026-11-02', inputs },
    })!;
    expect(first.changes[0]!.kind).toBe('deload');
    // Long after the last one, another lighter week
    const long = propose({
      workouts: tired,
      deloads: [{ from: '2026-07-06', to: '2026-07-12' }],
      previous: { weekStart: '2026-12-07', inputs },
    })!;
    expect(long.changes[0]!.kind).toBe('deload');
  });

  it('does not read the hard week before a lighter week as tiredness again', () => {
    const result = propose({
      weekStart: '2026-12-14',
      workouts: history((i) => ({ 1: three(60, 10 + (i % 2)) }), { sessionRpe: 9 }).map((w, i) =>
        i < 6 ? w : { ...w, sessionRpe: 7 },
      ),
      deloads: [{ from: '2026-12-07', to: '2026-12-13' }],
    })!;
    expect(result.inputs).toMatchObject({ meanRpe: 7, tiredSigns: [] });
  });

  it('leaves its sessions out of the rules, and changes nothing while it lasts', () => {
    const deloads = [{ from: '2026-12-14', to: '2026-12-20' }];
    const light = history((i) => ({ 1: i < 6 ? three(60, 12) : three(52.5, 12) }));
    expect(propose({ workouts: light, deloads })!.changes[0]).toMatchObject({ fromKg: 60 });
    const lasting = [{ from: '2026-12-16', to: '2026-12-22' }];
    expect(propose({ workouts: light, deloads: lasting })).toMatchObject({
      changes: [],
      reasons: ['deload_active'],
    });
  });
});

describe('applyAdaptation and undoAdaptation (AC10, AC13, AC14)', () => {
  const routine = program(item(1), item(2), item(4, { tracking: 'reps' }), plank);
  const base = { label: 'x', sessions: 2 };
  const range = { min: 8, max: 12 };
  const to = { exerciseId: uuid(5), label: 'Ejercicio 5' };
  const changes = [
    { kind: 'raise_weight', id: uuid(1), ...base, range, fromKg: 60, toKg: 62.5, reps: 8 },
    { kind: 'swap', id: uuid(2), ...base, candidates: [to], to },
    { kind: 'raise_reps', id: uuid(4), ...base, from: range, to: { min: 10, max: 14 } },
    { kind: 'raise_time', id: uuid(3), ...base, fromS: 30, toS: 40 },
  ] satisfies TrainingAdaptation['changes'];
  const exercises = new Map(CATALOG.map((e) => [e.id, e]));
  const facts: AdaptationFacts = {
    createdAt: '2026-12-21T07:00:00.000Z',
    profile: { safetyFlags: [], injuryAreas: [] },
    catalog: CATALOG,
    stats: new Map(),
  };
  const statsOf = (sets: Log['sets'], lastDoneAt: string) =>
    new Map<string, ExerciseStats>([
      [
        uuid(1),
        {
          exerciseId: uuid(1),
          last: {
            workoutId: uuid(50),
            localDate: lastDoneAt.slice(0, 10),
            sets: done(TODAY, { 1: { sets } }).exercises[0]!.sets,
          },
          bests: NO_BESTS,
          lastDoneAt,
        },
      ],
    ]);
  const apply = (changeIds: string[], over: Partial<Parameters<typeof applyAdaptation>[0]> = {}) =>
    applyAdaptation({
      program: routine,
      changes,
      changeIds,
      exercises,
      facts,
      now: NOW,
      today: TODAY,
      locale: 'es',
      ...over,
    });

  it('writes only the ticked changes, and keeps sets, rests, ids and order', () => {
    const result = apply([uuid(1), uuid(2), uuid(3)]);
    if (!result.ok) throw new Error('stale');
    const [press, swapped, reps, hold] = result.program.sessions[0]!.exercises;
    expect(press!.next).toEqual({ weightKg: 62.5, reps: 8, durationS: null, setAt: NOW });
    expect(swapped).toMatchObject({ exerciseId: uuid(5), sets: 3, repsMin: 8, restS: 120 });
    expect(reps).toEqual(routine.sessions[0]!.exercises[2]);
    expect(hold).toMatchObject({ durationS: 40, next: { durationS: 40 } });
    expect(result.program).toMatchObject({ id: routine.id, recordedAt: NOW });
    expect(result.program.sessions[0]!.id).toBe(SESSION);
    expect(result.deload).toBeNull();
  });

  it('refuses an unknown change, a routine that changed and a swap without a pick', () => {
    expect(apply([uuid(99)])).toEqual({ ok: false, staleIds: [uuid(99)] });
    const edited = program(item(1, { repsMax: 10 }), item(2));
    expect(apply([uuid(1), uuid(2), uuid(3)], { program: edited })).toEqual({
      ok: false,
      staleIds: [uuid(1), uuid(3)],
    });
    expect(changeFits(edited, changes[0]!)).toBe(false);
    const noPick = { ...changes[1]!, to: null } as TrainingAdaptation['changes'][number];
    expect(canApplyChange(routine, noPick)).toBe(false);
    expect(apply([uuid(2)], { changes: [noPick] })).toMatchObject({ ok: false });
  });

  it('refuses a swap for an exercise already in the routine', () => {
    expect(changeFits(program(item(1), item(2), item(5)), changes[1]!)).toBe(false);
  });

  it('refuses what the profile stopped since', () => {
    const now = (profile: Partial<AdaptationFacts['profile']>) =>
      changes
        .filter((c) =>
          canApplyChange(routine, c, { ...facts, profile: { ...facts.profile, ...profile } }),
        )
        .map((c) => c.kind);
    expect(now({})).toHaveLength(4);
    expect(now({ safetyFlags: ['high_training_load'] })).toEqual(['swap']);
    expect(now({ safetyFlags: ['injury'] })).toEqual([]);
    expect(now({ safetyFlags: ['injury'], injuryAreas: ['shoulder'] })).toEqual([
      'swap',
      'raise_time',
    ]);
  });

  it('refuses a load that newer logs contradict', () => {
    const after = (sets: Log['sets'], at = '2026-12-21T08:00:00.000Z') =>
      canApplyChange(routine, changes[0]!, { ...facts, stats: statsOf(sets, at) });
    expect(after(three(60, 10).sets)).toBe(true);
    expect(after(three(60, 6).sets)).toBe(false);
    expect(after(three(65, 8).sets)).toBe(false);
    expect(after(three(57.5, 8).sets)).toBe(false);
    expect(after(three(65, 8).sets, '2026-12-18T17:00:00.000Z')).toBe(true);
    const lower = {
      ...changes[0]!,
      kind: 'lower_weight',
      toKg: 57.5,
    } as TrainingAdaptation['changes'][number];
    const holds = (reps: number) =>
      canApplyChange(routine, lower, {
        ...facts,
        stats: statsOf(three(60, reps).sets, '2026-12-21T08:00:00.000Z'),
      });
    expect([holds(6), holds(9)]).toEqual([true, false]);
  });

  it('opens with everything ticked but the swaps', () => {
    expect(defaultChangeIds(routine, changes)).toEqual([uuid(1), uuid(4), uuid(3)]);
  });

  it('a lighter week keeps the targets and the weight to go back to', () => {
    const result = apply(['deload'], {
      changes: [{ kind: 'deload', id: 'deload' }],
      // The warm-up sets do not count
      facts: {
        ...facts,
        stats: statsOf([[20, 10], [40, 10], ...three(60, 9).sets], '2026-12-18T17:00:00.000Z'),
      },
    });
    if (!result.ok) throw new Error('stale');
    expect(result.deload).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    const [press, squat] = result.program.sessions[0]!.exercises;
    expect(press).toMatchObject({
      sets: 3,
      repsMin: 8,
      next: { weightKg: 60, reps: null, setAt: '2026-12-28T04:00:00.000Z' },
    });
    expect(squat!.next).toBeUndefined();
  });

  it('undoes the routine it wrote, and nothing newer', () => {
    const result = apply([uuid(1)]);
    if (!result.ok) throw new Error('stale');
    const before = { sessions: routine.sessions, appliedAt: NOW };
    const later = '2026-12-21T09:00:08.000Z';
    expect(undoAdaptation(result.program, before, later)).toEqual({
      ...routine,
      recordedAt: later,
    });
    expect(undoAdaptation({ ...result.program, recordedAt: later }, before, later)).toBeNull();
  });
});

describe('adaptationToShow (AC1, AC3)', () => {
  const adaptation = (status: TrainingAdaptation['status']) => ({
    adaptation: { weekStart: WEEK, status } as TrainingAdaptation,
  });
  it('shows it until the decision or until it is closed', () => {
    expect(adaptationToShow(adaptation('proposed'), null)).not.toBeNull();
    expect(adaptationToShow(adaptation('no_change'), '2026-12-07')).not.toBeNull();
    expect(adaptationToShow(adaptation('no_change'), WEEK)).toBeNull();
    expect(adaptationToShow(adaptation('accepted'), null)).toBeNull();
    expect(adaptationToShow({ adaptation: null }, null)).toBeNull();
  });
});
