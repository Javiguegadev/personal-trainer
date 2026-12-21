import {
  ProposalRequestSchema,
  type Exercise,
  type ProgramExercise,
  type ProgramSession,
  type Workout,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { ProgramDraft } from '../training/routine';
import {
  clientRecentExerciseIds,
  proposalExercises,
  routineProposalPayload,
} from './routine-draft';

/**
 * A professional's routine in proposal mode (spec 022 AC12, D49): the exercises it can hold (never
 * the professional's own), the client's recent ones, and the proposal built from the editor's draft.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const catalogExercise = (n: number, name: string, over: Partial<Exercise> = {}): Exercise => ({
  id: uuid(n),
  key: `ex-${n}`,
  origin: 'catalog',
  nameEs: name,
  nameEn: name,
  synonymsEs: [],
  synonymsEn: [],
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: [],
  loadAreas: [],
  popularity: 50,
  source: 'wger',
  ...over,
});

const BENCH = catalogExercise(1, 'Press de banca');
const SQUAT = catalogExercise(2, 'Sentadilla');
// The professional's own exercise: the client could not use it.
const PROS_OWN = catalogExercise(3, 'Press del profesional', {
  key: null,
  origin: 'user',
  popularity: 0,
  source: null,
});

const programExercise = (id: string | null, label: string, over: Partial<ProgramExercise> = {}) =>
  ({
    exerciseId: id,
    label,
    tracking: 'weight_reps',
    sets: 3,
    repsMin: 8,
    repsMax: 12,
    durationS: null,
    restS: 90,
    ...over,
  }) satisfies ProgramExercise;

const workout = (localDate: string, exercises: Workout['exercises']) => ({
  localDate,
  startedAt: `${localDate}T18:00:00.000Z`,
  exercises,
});

describe('proposalExercises: what a routine proposal can hold (D49)', () => {
  it('offers the catalog without the professional’s own exercises', () => {
    const list = proposalExercises({
      exercises: [BENCH, PROS_OWN, SQUAT],
      program: null,
      workouts: [],
    });
    expect(list.map((e) => e.id)).toEqual([BENCH.id, SQUAT.id]);
  });

  it('adds the client’s own exercises of their routine and workouts, once, after the catalog', () => {
    const session: ProgramSession = {
      id: uuid(11),
      name: 'A',
      exercises: [
        programExercise(BENCH.id, 'Press de banca'),
        programExercise(uuid(21), 'Remo en máquina del gimnasio'),
        programExercise(null, 'Borrado'),
      ],
    };
    const list = proposalExercises({
      exercises: [BENCH, SQUAT],
      program: { sessions: [session] },
      workouts: [
        workout('2026-12-01', [
          {
            exerciseId: uuid(22),
            label: 'Paseo con kettlebell',
            tracking: 'distance_duration',
            sets: [],
          },
          {
            exerciseId: uuid(21),
            label: 'Remo (nombre antiguo)',
            tracking: 'weight_reps',
            sets: [],
          },
        ]),
      ],
    });
    expect(list.map((e) => e.id)).toEqual([BENCH.id, SQUAT.id, uuid(21), uuid(22)]);
    // Named as the routine calls it; a distance exercise is cardio, as a custom exercise is.
    expect(list[2]).toMatchObject({
      origin: 'user',
      nameEs: 'Remo en máquina del gimnasio',
      nameEn: 'Remo en máquina del gimnasio',
      tracking: 'weight_reps',
      category: 'strength',
    });
    expect(list[3]).toMatchObject({ tracking: 'distance_duration', category: 'cardio' });
  });

  it('names a client’s exercise found only in workouts as their newest workout does', () => {
    const list = proposalExercises({
      exercises: [],
      program: null,
      workouts: [
        workout('2026-11-20', [
          { exerciseId: uuid(21), label: 'Remo viejo', tracking: 'weight_reps', sets: [] },
        ]),
        workout('2026-12-02', [
          { exerciseId: uuid(21), label: 'Remo nuevo', tracking: 'weight_reps', sets: [] },
        ]),
      ],
    });
    expect(list.map((e) => e.nameEs)).toEqual(['Remo nuevo']);
  });
});

describe('clientRecentExerciseIds: the client’s recents', () => {
  it('lists the exercises most recently done first, at most the picker’s 20', () => {
    const records = Array.from({ length: 25 }, (_, i) => ({
      exerciseId: uuid(100 + i),
      lastDoneAt: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(),
    }));
    const ids = clientRecentExerciseIds(records);
    expect(ids).toHaveLength(20);
    expect(ids[0]).toBe(uuid(124));
    expect(ids.at(-1)).toBe(uuid(105));
  });
});

describe('routineProposalPayload: the proposal from the editor (AC12)', () => {
  const draft: ProgramDraft = {
    id: uuid(50),
    name: '  Rutina de Ana  ',
    origin: 'template',
    templateKey: 'full-body-ab',
    aiJobId: null,
    sessions: [
      {
        id: uuid(11),
        name: ' A ',
        exercises: [programExercise(BENCH.id, 'Press de banca'), programExercise(null, 'Borrado')],
      },
      { id: uuid(12), name: 'B', exercises: [programExercise(SQUAT.id, 'Sentadilla')] },
    ],
  };

  it('keeps the sessions’ ids and leaves out exercises that are gone', () => {
    const payload = routineProposalPayload(draft, {
      id: uuid(50),
      recordedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(payload).toEqual({
      kind: 'routine',
      program: {
        name: 'Rutina de Ana',
        origin: 'template',
        templateKey: 'full-body-ab',
        aiJobId: null,
        sessions: [
          {
            id: uuid(11),
            name: 'A',
            exercises: [
              {
                exerciseId: BENCH.id,
                sets: 3,
                repsMin: 8,
                repsMax: 12,
                durationS: null,
                restS: 90,
              },
            ],
          },
          {
            id: uuid(12),
            name: 'B',
            exercises: [
              {
                exerciseId: SQUAT.id,
                sets: 3,
                repsMin: 8,
                repsMax: 12,
                durationS: null,
                restS: 90,
              },
            ],
          },
        ],
      },
      base: { programId: uuid(50), recordedAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(ProposalRequestSchema.safeParse({ payload, note: null }).success).toBe(true);
  });

  it('has no base when the client had no routine', () => {
    expect(routineProposalPayload(draft, null).base).toBeNull();
  });
});
