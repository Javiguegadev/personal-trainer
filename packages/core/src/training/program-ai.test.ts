import {
  WorkoutProgramAiResultSchema,
  WorkoutProgramAiSliceSchema,
  type BodyArea,
  type Equipment,
  type ExerciseTracking,
  type MuscleGroup,
  type PlannedActivity,
  type SafetyFlag,
  type WorkoutProgramAiOutput,
  type WorkoutProgramAiSlice,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { ProgramCatalogEntry } from './injury';
import {
  avoidMatchEveLegs,
  capWeeklyVolume,
  fallbackProgram,
  frequentExerciseKeys,
  scheduleProgram,
  screenProgramReason,
  screenProgramSummary,
  weeklyMuscleSets,
  workoutProgramAiSlice,
  workoutProgramFromAi,
  type WorkoutProgramAiInput,
} from './program-ai';
import { routineExerciseKeys } from './routine';

const TODAY = '2026-12-21'; // a Monday

function ids(prefix = '8000') {
  let n = 0;
  return () => `00000000-0000-4000-${prefix}-${String(++n).padStart(12, '0')}`;
}

let exerciseCount = 0;
const ex = (
  key: string,
  primaryMuscles: MuscleGroup[],
  secondaryMuscles: MuscleGroup[],
  equipment: Equipment[],
  loadAreas: BodyArea[],
  tracking: ExerciseTracking = 'weight_reps',
): ProgramCatalogEntry => ({
  id: `00000000-0000-4000-9000-${String(++exerciseCount).padStart(12, '0')}`,
  key,
  origin: 'catalog',
  nameEs: `es ${key}`,
  nameEn: `en ${key}`,
  tracking,
  category: tracking === 'distance_duration' ? 'cardio' : 'strength',
  primaryMuscles,
  secondaryMuscles,
  equipment,
  loadAreas,
});

const CATALOG: ProgramCatalogEntry[] = [
  ex(
    'press-banca',
    ['chest'],
    ['shoulders', 'triceps'],
    ['barbell'],
    ['shoulder', 'elbow', 'wrist_hand'],
  ),
  ex(
    'press-inclinado-mancuernas',
    ['chest'],
    ['shoulders', 'triceps'],
    ['dumbbell'],
    ['shoulder', 'elbow'],
  ),
  ex('remo-barra', ['back'], ['biceps'], ['barbell'], ['elbow', 'wrist_hand', 'lower_back']),
  ex('jalon-pecho', ['back'], ['biceps'], ['cable'], ['shoulder', 'elbow']),
  ex('remo-mancuerna', ['back'], ['biceps'], ['dumbbell'], ['elbow', 'wrist_hand']),
  ex('press-militar', ['shoulders'], ['triceps'], ['barbell'], ['shoulder', 'elbow', 'lower_back']),
  ex('elevaciones-laterales', ['shoulders'], [], ['dumbbell'], ['shoulder']),
  ex('curl-mancuernas', ['biceps'], ['forearms'], ['dumbbell'], ['elbow', 'wrist_hand']),
  ex('triceps-polea', ['triceps'], [], ['cable'], ['elbow']),
  ex(
    'flexiones',
    ['chest'],
    ['shoulders', 'triceps'],
    ['bodyweight'],
    ['shoulder', 'wrist_hand'],
    'reps',
  ),
  ex('plancha', ['core'], [], ['bodyweight'], [], 'duration'),
  ex('crunch', ['core'], [], ['bodyweight'], ['neck'], 'reps'),
  ex('sentadilla', ['quads'], ['glutes', 'hamstrings'], ['barbell'], ['lower_back', 'hip', 'knee']),
  ex('prensa', ['quads'], ['glutes'], ['machine'], ['hip', 'knee']),
  ex('peso-muerto-rumano', ['hamstrings'], ['glutes', 'back'], ['barbell'], ['lower_back', 'hip']),
  ex('extension-cuadriceps', ['quads'], [], ['machine'], ['knee']),
  ex('curl-femoral-tumbado', ['hamstrings'], [], ['machine'], ['knee']),
  ex('hip-thrust', ['glutes'], ['hamstrings'], ['barbell'], ['lower_back', 'hip']),
  ex('gemelos-pie', ['calves'], [], ['machine'], ['ankle_foot']),
  ex('zancadas', ['quads'], ['glutes', 'hamstrings'], ['dumbbell'], ['hip', 'knee', 'ankle_foot']),
  ex('puente-gluteo', ['glutes'], ['hamstrings'], ['bodyweight'], ['hip'], 'reps'),
  ex('cinta-correr', ['quads'], ['calves'], ['machine'], ['knee'], 'distance_duration'),
];
const byKey = new Map(CATALOG.map((e) => [e.key!, e]));

const strength = (
  days: [number, number | null][],
  minutes = 60,
  sessionsPerWeek = days.length,
): PlannedActivity =>
  ({
    kind: 'strength',
    label: null,
    sessionsPerWeek,
    minutesPerSession: minutes,
    intensity: 'moderate',
    days: days.map(([weekday, startMinute]) => ({ weekday, startMinute, isMatch: false })),
  }) as PlannedActivity;

/** Football on Tuesday, a match on Saturday. */
const football: PlannedActivity = {
  kind: 'sport',
  label: 'fútbol',
  sessionsPerWeek: 2,
  minutesPerSession: 90,
  intensity: 'hard',
  days: [
    { weekday: 2, startMinute: 1200, isMatch: false },
    { weekday: 6, startMinute: 600, isMatch: true },
  ],
};

const MON_WED_FRI = strength([
  [1, 1110],
  [3, 1110],
  [5, null],
]);

function input(
  over: {
    flags?: SafetyFlag[];
    activities?: PlannedActivity[];
    birthDate?: string;
    focus?: WorkoutProgramAiInput['profile']['trainingFocus'];
    request?: Partial<WorkoutProgramAiInput['request']>;
    frequent?: string[];
  } = {},
): WorkoutProgramAiInput {
  return {
    profile: {
      goal: 'maintain',
      trainingFocus: over.focus === undefined ? 'hypertrophy' : over.focus,
      birthDate: over.birthDate ?? '1995-05-01',
      safetyFlags: over.flags ?? [],
      plannedActivities: over.activities ?? [MON_WED_FRI],
      week: {
        workPattern: 'fixed',
        workBlocks: [{ weekday: 1, startMinute: 540, endMinute: 1020 }],
        dayStartMinute: 0,
      },
    },
    request: {
      experience: 'intermediate',
      equipment: 'full_gym',
      injury: null,
      preference: '',
      locale: 'es',
      localDate: TODAY,
      ...over.request,
    },
    catalog: CATALOG,
    frequentExercises: over.frequent ?? [],
  };
}

function okSlice(i: WorkoutProgramAiInput) {
  const start = workoutProgramAiSlice(i);
  if (start.type !== 'ok') throw new Error(`expected ok, got ${start.type}`);
  return start;
}

const KNEE_CLEAR = {
  bothering: true as const,
  areas: ['knee' as const],
  signs: [],
  willSeeProfessional: null,
};

describe('workoutProgramAiSlice (spec 030 AC4–AC6, AC15)', () => {
  it('offers nothing with pregnancy or ed_soft_stop (AC4)', () => {
    expect(workoutProgramAiSlice(input({ flags: ['pregnancy'] })).type).toBe('unavailable');
    expect(workoutProgramAiSlice(input({ flags: ['ed_soft_stop'] })).type).toBe('unavailable');
  });

  it('needs a strength activity (AC1)', () => {
    expect(workoutProgramAiSlice(input({ activities: [football] })).type).toBe('no_gym_days');
  });

  it('needs the injury screen when the profile declares an injury (AC6)', () => {
    expect(workoutProgramAiSlice(input({ flags: ['injury'] })).type).toBe('screen_required');
  });

  it('stops on nerve signs in the lower back (AC6)', () => {
    const start = workoutProgramAiSlice(
      input({
        flags: ['injury'],
        request: {
          injury: {
            bothering: true,
            areas: ['lower_back'],
            signs: ['nerve'],
            willSeeProfessional: null,
          },
        },
      }),
    );
    expect(start).toMatchObject({ type: 'stop', injury: { stopReason: 'nerve_spine' } });
  });

  it('stops when the areas leave fewer than 12 exercises', () => {
    const start = workoutProgramAiSlice(
      input({
        flags: ['injury'],
        request: {
          equipment: 'bodyweight',
          injury: { bothering: true, areas: ['hip'], signs: [], willSeeProfessional: null },
        },
      }),
    );
    expect(start).toMatchObject({ type: 'stop', injury: { stopReason: 'too_few_exercises' } });
  });

  it('carries only the training and schedule memories (spec 032 AC14)', () => {
    const memories = [
      { category: 'food' as const, text: 'Le gusta el picante' },
      { category: 'training' as const, text: 'Prefiere mancuernas' },
    ];
    expect(okSlice({ ...input({}), memories }).slice.memories).toEqual([memories[1]]);
  });

  it('holds only the slice of the Assumptions (AC15)', () => {
    const { slice, injury } = okSlice(
      input({
        flags: ['injury'],
        activities: [MON_WED_FRI, football],
        request: {
          preference: '  quiero mejorar en dominadas ',
          injury: { ...KNEE_CLEAR, signs: ['swelling'], willSeeProfessional: false },
        },
        frequent: ['sentadilla', 'press-banca', 'cinta-correr', 'no-existe'],
      }),
    );
    expect(WorkoutProgramAiSliceSchema.parse(slice)).toEqual(slice);
    expect(Object.keys(slice).sort()).toEqual(
      [
        'ageBand',
        'avoidAreas',
        'conservative',
        'equipment',
        'exercises',
        'experience',
        'focus',
        'frequentExercises',
        'goal',
        'gym',
        'limits',
        'locale',
        'otherActivities',
        'preference',
        'memories',
        'sessionsMax',
        'work',
      ].sort(),
    );
    expect(injury.outcome).toBe('see_professional');
    expect(slice).toMatchObject({
      ageBand: '18-39',
      avoidAreas: ['knee'],
      conservative: true,
      preference: 'quiero mejorar en dominadas',
      frequentExercises: ['press-banca'],
      gym: {
        days: [
          { weekday: 1, startMinute: 1110, minutes: 60 },
          { weekday: 3, startMinute: 1110, minutes: 60 },
          { weekday: 5, startMinute: null, minutes: 60 },
        ],
        chooseDays: 0,
        chooseMinutes: null,
      },
      otherActivities: [{ kind: 'sport', label: 'fútbol', minutes: 90, sessionsPerWeek: 2 }],
      work: { pattern: 'fixed', blocks: [{ weekday: 1, startMinute: 540, endMinute: 1020 }] },
    });
    const keys = slice.exercises.map((e) => e.key);
    expect(keys).not.toContain('sentadilla');
    expect(keys).not.toContain('cinta-correr');
    expect(keys).toContain('press-banca');
    // No warning answer, no birth date, no injury text.
    const text = JSON.stringify(slice);
    for (const secret of ['swelling', '1995', 'willSeeProfessional', 'signs']) {
      expect(text).not.toContain(secret);
    }
  });

  it('gives the limits of the profile (Assumptions: bounds)', () => {
    const limits = (i: WorkoutProgramAiInput) => {
      const { slice } = okSlice(i);
      return { ...slice.limits, sessionsMax: slice.sessionsMax };
    };
    const six = strength([
      [1, null],
      [2, null],
      [3, null],
      [4, null],
      [5, null],
      [6, null],
    ]);
    expect(limits(input({ activities: [six] }))).toEqual({
      repsMin: 4,
      setsMax: 5,
      weeklySetsPerMuscle: 16,
      sessionsMax: 6,
    });
    expect(limits(input({ activities: [six], request: { experience: 'beginner' } }))).toEqual({
      repsMin: 6,
      setsMax: 3,
      weeklySetsPerMuscle: 10,
      sessionsMax: 6,
    });
    expect(
      limits(input({ activities: [six], flags: ['teen_limited'], birthDate: '2010-01-01' })),
    ).toEqual({
      repsMin: 6,
      setsMax: 3,
      weeklySetsPerMuscle: 10,
      sessionsMax: 4,
    });
    expect(limits(input({ activities: [six], flags: ['medical_condition'] }))).toEqual({
      repsMin: 6,
      setsMax: 5,
      weeklySetsPerMuscle: 10,
      sessionsMax: 6,
    });
    expect(
      limits(
        input({
          activities: [six],
          flags: ['high_training_load'],
          request: { experience: 'advanced' },
        }),
      ),
    ).toMatchObject({ repsMin: 4, weeklySetsPerMuscle: 10 });
    expect(
      limits(
        input({ activities: [six], birthDate: '1950-01-01', request: { experience: 'advanced' } }),
      ),
    ).toMatchObject({ weeklySetsPerMuscle: 10 });
    expect(limits(input({ activities: [six], request: { experience: 'advanced' } }))).toMatchObject(
      {
        weeklySetsPerMuscle: 20,
      },
    );
    expect(limits(input({ activities: [six], focus: 'sport_performance' }))).toMatchObject({
      sessionsMax: 3,
    });
    expect(
      limits(
        input({
          activities: [six],
          flags: ['injury'],
          request: { injury: { ...KNEE_CLEAR, signs: ['swelling'], willSeeProfessional: true } },
        }),
      ),
    ).toEqual({ repsMin: 8, setsMax: 3, weeklySetsPerMuscle: 10, sessionsMax: 6 });
    // Never more distinct sessions than gym days.
    expect(limits(input())).toMatchObject({ sessionsMax: 3 });
  });

  it('reads the age band from the birth date on the request day', () => {
    const band = (birthDate: string) => okSlice(input({ birthDate })).slice.ageBand;
    expect(band('2009-12-22')).toBe('16-17');
    expect(band('2008-12-21')).toBe('18-39');
    expect(band('1986-12-22')).toBe('18-39');
    expect(band('1986-12-21')).toBe('40-64');
    expect(band('1961-12-21')).toBe('65+');
  });

  it('lets the model choose the days of an activity without days, at most 6 placed', () => {
    const { slice } = okSlice(input({ activities: [strength([], 45, 3)] }));
    expect(slice.gym).toEqual({ days: [], chooseDays: 3, chooseMinutes: 45 });
    const mixed = okSlice(input({ activities: [strength([[2, 600]], 50), strength([], 40, 2)] }))
      .slice.gym;
    expect(mixed).toEqual({
      days: [{ weekday: 2, startMinute: 600, minutes: 50 }],
      chooseDays: 2,
      chooseMinutes: 40,
    });
    const seven = strength([1, 2, 3, 4, 5, 6, 7].map((d) => [d, null]));
    expect(okSlice(input({ activities: [seven] })).slice.gym.days.map((d) => d.weekday)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(
      okSlice(input({ activities: [strength([[1, null]]), strength([], 60, 14)] })).slice.gym,
    ).toMatchObject({ chooseDays: 5 });
  });

  it('leaves out an activity label with a safety term', () => {
    const odd = { ...football, label: 'ayuno y cardio' };
    expect(okSlice(input({ activities: [MON_WED_FRI, odd] })).slice.otherActivities[0]?.label).toBe(
      null,
    );
  });
});

describe('frequentExerciseKeys (the 10 most logged catalog exercises)', () => {
  it('counts by exercise, ties by the latest, catalog ones only', () => {
    const id = (key: string) => byKey.get(key)!.id;
    const custom = '00000000-0000-4000-9999-000000000001';
    const entries = [
      { exerciseId: id('press-banca'), localDate: '2026-12-01' },
      { exerciseId: id('sentadilla'), localDate: '2026-12-02' },
      { exerciseId: id('sentadilla'), localDate: '2026-12-03' },
      { exerciseId: id('remo-barra'), localDate: '2026-12-10' },
      { exerciseId: custom, localDate: '2026-12-10' },
      { exerciseId: custom, localDate: '2026-12-11' },
      { exerciseId: null, localDate: '2026-12-11' },
    ];
    expect(frequentExerciseKeys(entries, CATALOG)).toEqual([
      'sentadilla',
      'remo-barra',
      'press-banca',
    ]);
    expect(frequentExerciseKeys(entries, CATALOG, 1)).toEqual(['sentadilla']);
  });
});

describe('screenProgramReason (AC10, D38 for training)', () => {
  it('keeps a plain reason and cuts a long one at a word', () => {
    expect(screenProgramReason('  Empuje y   tirón separados para recuperar mejor ')).toBe(
      'Empuje y tirón separados para recuperar mejor',
    );
    const long = `${'Torso con press y remo '.repeat(10)}fin`;
    const cut = screenProgramReason(long)!;
    expect(cut.length).toBeLessThanOrEqual(140);
    expect(long.startsWith(cut)).toBe(true);
    expect(cut.endsWith(' ')).toBe(false);
  });

  it('allows training words that look like the blocked ones', () => {
    for (const ok of [
      'Peso muerto rumano para la cadena posterior',
      'Ejercicios con tu peso corporal',
      'Abdominales y core al final',
      'Full body para empezar',
    ]) {
      expect(screenProgramReason(ok)).toBe(ok);
    }
  });

  it('drops numbers, body talk, burning, injuries and promises', () => {
    for (const bad of [
      'Tres sesiones de pierna',
      'Haz 4 series',
      'Para perder peso',
      'Quema grasa con circuitos',
      'Tonifica brazos',
      'Define el abdomen para el verano',
      'Cuida tu lesión de rodilla',
      'Previene lesiones',
      'Resultados garantizados',
      'Lose weight faster',
      'Burn fat',
      '',
    ]) {
      expect(screenProgramReason(bad)).toBeNull();
    }
  });
});

describe('number words that are not numbers (D15, from the eval)', () => {
  it('keeps "mitad de semana" and the English "once"', () => {
    for (const ok of [
      'Segundo día de pierna a mitad de semana',
      'Centra la mitad de la semana en cuádriceps',
      'Training a muscle more than once a week gave more growth',
    ]) {
      expect(screenProgramReason(ok), ok).toBe(ok);
    }
  });

  it('still drops a half and the Spanish eleven', () => {
    for (const bad of [
      'Haz la mitad de series',
      'Son once series de pecho',
      'Trabajas once ejercicios a la semana',
      'Half the sets go to legs',
    ]) {
      expect(screenProgramReason(bad), bad).toBeNull();
    }
  });
});

describe('screenProgramSummary (AC10, spec 029 AC10)', () => {
  const context = { flags: [] as SafetyFlag[], contextNumbers: [3, 60] };

  it('takes the cited ids from the text and the list, and strips the markers', () => {
    expect(
      screenProgramSummary(
        'Entrenar cada músculo dos días por semana funciona [g-frequency-01]. Tus 3 días encajan.',
        [],
        context,
      ),
    ).toBeNull(); // "dos": numbers go as digits
    expect(
      screenProgramSummary(
        'Cada músculo trabaja 2 días por semana [g-frequency-01], con 3 días de gimnasio.',
        ['g-volume-04'],
        context,
      ),
    ).toEqual({
      text: 'Cada músculo trabaja 2 días por semana, con 3 días de gimnasio.',
      cited: ['g-volume-04', 'g-frequency-01'],
    });
  });

  it('drops a summary with a number its passages do not hold, or an unknown passage', () => {
    expect(
      screenProgramSummary('Haz 25 series por semana [g-frequency-01].', [], context),
    ).toBeNull();
    expect(screenProgramSummary('Sesiones de torso y pierna.', ['g-nope-01'], context)).toBeNull();
    expect(screenProgramSummary('Sesiones de torso y pierna.', ['nonsense'], context)).toBeNull();
  });

  it('drops blocked words and cuts a long summary at a sentence', () => {
    expect(screenProgramSummary('Un programa para quemar grasa.', [], context)).toBeNull();
    const first = 'Torso y pierna en días alternos para que cada grupo descanse entre sesiones.';
    const text = `${first} ${'Los ejercicios multiarticulares van primero y los de aislamiento después. '.repeat(5)}`;
    const out = screenProgramSummary(text, [], context)!;
    expect(out.text.length).toBeLessThanOrEqual(300);
    expect(out.text.endsWith('.')).toBe(true);
    expect(out.text.startsWith(first)).toBe(true);
    expect(screenProgramSummary('x'.repeat(301), [], context)).toBeNull();
  });
});

describe('weeklyMuscleSets and capWeeklyVolume (Assumptions: weekly hard sets)', () => {
  const squat = { ...byKey.get('sentadilla')!, sets: 4 };
  const rdl = { ...byKey.get('peso-muerto-rumano')!, sets: 3 };
  const leg = { ...byKey.get('extension-cuadriceps')!, sets: 3 };

  it('counts a primary muscle 1 and a secondary 0.5, per placement', () => {
    expect(weeklyMuscleSets([[squat, rdl]], [2])).toEqual({
      quads: 8,
      glutes: 7,
      hamstrings: 10,
      back: 3,
    });
    expect(weeklyMuscleSets([[squat], [rdl]], [1, 0])).toEqual({
      quads: 4,
      glutes: 2,
      hamstrings: 2,
    });
  });

  it('cuts sets from the last exercises down to the cap', () => {
    const capped = capWeeklyVolume([[squat, rdl, leg]], [2], 10)!;
    expect(capped[0]!.map((e) => e.sets)).toEqual([4, 3, 1]);
    const sets = weeklyMuscleSets(capped, [2]);
    expect(Math.max(...Object.values(sets))).toBeLessThanOrEqual(10);
  });

  it('is null when one set an exercise is still too much', () => {
    expect(capWeeklyVolume([[squat, leg, { ...leg }]], [6], 10)).toBeNull();
  });
});

describe('scheduleProgram (AC9)', () => {
  const gym = (days: number[], chooseDays = 0): WorkoutProgramAiSlice['gym'] => ({
    days: days.map((weekday) => ({ weekday, startMinute: 1110, minutes: 60 })),
    chooseDays,
    chooseMinutes: chooseDays > 0 ? 45 : null,
  });

  it("follows the model's session per declared day", () => {
    expect(
      scheduleProgram({
        gym: gym([1, 3, 5]),
        sessions: 2,
        modelSchedule: [
          { weekday: 1, session: 1 },
          { weekday: 3, session: 2 },
          { weekday: 5, session: 1 },
        ],
        matchWeekdays: [],
      }),
    ).toEqual([
      { weekday: 1, session: 0, startMinute: 1110, minutes: 60 },
      { weekday: 3, session: 1, startMinute: 1110, minutes: 60 },
      { weekday: 5, session: 0, startMinute: 1110, minutes: 60 },
    ]);
  });

  it('rotates the sessions on days the model left out or got wrong', () => {
    const days = scheduleProgram({
      gym: gym([1, 3, 5]),
      sessions: 3,
      modelSchedule: [
        { weekday: 1, session: 2 },
        { weekday: 3, session: 9 },
      ],
      matchWeekdays: [],
    });
    expect(days.map((d) => d.session)).toEqual([1, 2, 0]);
  });

  it('checks the days the model chooses: distinct, free, never on a match day', () => {
    const days = scheduleProgram({
      gym: gym([2], 3),
      sessions: 2,
      modelSchedule: [
        { weekday: 2, session: 1 },
        { weekday: 6, session: 2 }, // match day
        { weekday: 2, session: 2 }, // declared already
        { weekday: 4, session: 2 },
        { weekday: 4, session: 1 }, // repeated
        { weekday: 9, session: 1 },
      ],
      matchWeekdays: [6],
    });
    expect(days.map((d) => d.weekday)).toHaveLength(4);
    expect(days.map((d) => d.weekday)).not.toContain(6);
    expect(new Set(days.map((d) => d.weekday)).size).toBe(4);
    expect(days.find((d) => d.weekday === 4)).toEqual({
      weekday: 4,
      session: 1,
      startMinute: null,
      minutes: 45,
    });
  });

  it('spreads the days when the model chose none', () => {
    const days = scheduleProgram({
      gym: gym([], 3),
      sessions: 3,
      modelSchedule: [],
      matchWeekdays: [],
    });
    expect(days.map((d) => [d.weekday, d.session])).toEqual([
      [1, 0],
      [3, 1],
      [5, 2],
    ]);
  });
});

describe('avoidMatchEveLegs (AC9)', () => {
  it('reorders so the day before a match has no leg session', () => {
    // Thu upper (0), Fri lower (1), match on Saturday.
    const out = avoidMatchEveLegs(
      [
        { weekday: 4, session: 0 },
        { weekday: 5, session: 1 },
      ],
      [false, true],
      [6],
    );
    expect(out).toEqual({
      days: [
        { weekday: 4, session: 1 },
        { weekday: 5, session: 0 },
      ],
      notice: false,
    });
  });

  it('keeps the order and gives the notice when no order avoids it', () => {
    const days = [{ weekday: 5, session: 0 }];
    expect(avoidMatchEveLegs(days, [true], [6])).toEqual({ days, notice: true });
  });

  it('wraps a Monday match to Sunday', () => {
    const out = avoidMatchEveLegs(
      [
        { weekday: 3, session: 0 },
        { weekday: 7, session: 1 },
      ],
      [false, true],
      [1],
    );
    expect(out.days).toEqual([
      { weekday: 3, session: 1 },
      { weekday: 7, session: 0 },
    ]);
  });
});

const exercisePick = (
  key: string,
  over: Partial<WorkoutProgramAiOutput['sessions'][number]['exercises'][number]> = {},
) => ({ key, sets: 3, repsMin: 8, repsMax: 12, durationS: null, restS: 90, ...over });

const UPPER = ['press-banca', 'remo-barra', 'press-militar', 'jalon-pecho', 'curl-mancuernas'];
const LOWER = ['sentadilla', 'peso-muerto-rumano', 'prensa', 'curl-femoral-tumbado', 'gemelos-pie'];

const output = (over: Partial<WorkoutProgramAiOutput> = {}): WorkoutProgramAiOutput => ({
  name: 'Torso pierna',
  summary: 'Cada músculo trabaja 2 días por semana [g-frequency-01].',
  cited: [],
  sessions: [
    {
      name: 'Torso',
      reason: 'Empuje y tirón juntos',
      exercises: UPPER.map((k) => exercisePick(k)),
    },
    {
      name: 'Pierna',
      reason: 'Cadena anterior y posterior',
      exercises: LOWER.map((k) => exercisePick(k)),
    },
  ],
  schedule: [
    { weekday: 1, session: 1 },
    { weekday: 3, session: 2 },
    { weekday: 5, session: 1 },
  ],
  ...over,
});

const NAMES = { program: 'Programa con IA', session: (i: number) => `Sesión ${'ABCDEF'[i]}` };

function fromAi(i: WorkoutProgramAiInput, out: WorkoutProgramAiOutput) {
  const { slice, injury } = okSlice(i);
  return workoutProgramFromAi({
    slice,
    request: i.request,
    injury,
    output: out,
    catalog: CATALOG,
    flags: i.profile.safetyFlags,
    names: NAMES,
    newId: ids(),
  });
}

describe('workoutProgramFromAi (AC7, AC9, AC10)', () => {
  it('builds the program, its schedule, reasons and summary', () => {
    const result = fromAi(input(), output())!;
    expect(WorkoutProgramAiResultSchema.parse(result)).toEqual(result);
    expect(result.program.name).toBe('Torso pierna');
    expect(result.program.sessions.map((s) => s.name)).toEqual(['Torso', 'Pierna']);
    const [upper, lower] = result.program.sessions;
    expect(upper!.exercises[0]).toEqual({
      exerciseId: byKey.get('press-banca')!.id,
      label: 'es press-banca',
      tracking: 'weight_reps',
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      durationS: null,
      restS: 90,
    });
    expect(result.schedule).toEqual([
      { weekday: 1, sessionId: upper!.id, startMinute: 1110, minutes: 60 },
      { weekday: 3, sessionId: lower!.id, startMinute: 1110, minutes: 60 },
      { weekday: 5, sessionId: upper!.id, startMinute: null, minutes: 60 },
    ]);
    expect(result.reasons).toEqual([
      { sessionId: upper!.id, text: 'Empuje y tirón juntos' },
      { sessionId: lower!.id, text: 'Cadena anterior y posterior' },
    ]);
    expect(result.summary).toEqual({
      text: 'Cada músculo trabaja 2 días por semana.',
      cited: ['g-frequency-01'],
    });
    expect(result).toMatchObject({ dropped: 0, notices: [], daysChosen: false });
    expect(result.injury.outcome).toBe('none');
  });

  it('drops unknown keys, areas left out and tracking mismatches (AC7)', () => {
    const i = input({ flags: ['injury'], request: { injury: KNEE_CLEAR } });
    const result = fromAi(
      i,
      output({
        sessions: [
          {
            name: 'Torso',
            reason: '',
            exercises: [...UPPER.map((k) => exercisePick(k)), exercisePick('no-existe')],
          },
          {
            name: 'Pierna',
            reason: '',
            exercises: [
              exercisePick('peso-muerto-rumano'),
              exercisePick('hip-thrust'),
              exercisePick('gemelos-pie'),
              exercisePick('puente-gluteo'),
              exercisePick('sentadilla'), // loads the knee
              exercisePick('plancha'), // duration exercise answered with reps
              exercisePick('cinta-correr'), // not offered
            ],
          },
        ],
      }),
    )!;
    expect(result.dropped).toBe(4);
    const all = result.program.sessions.flatMap((s) => s.exercises);
    const loads = (id: string | null) => CATALOG.find((e) => e.id === id)!.loadAreas;
    expect(all.every((e) => !loads(e.exerciseId).includes('knee'))).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it('is invalid when more than a third of the picks are dropped, or a session is too short', () => {
    expect(
      fromAi(
        input(),
        output({
          sessions: [
            {
              name: 'A',
              reason: '',
              exercises: ['x1', 'x2', 'x3', 'press-banca', 'remo-barra', 'jalon-pecho'].map((k) =>
                exercisePick(k),
              ),
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      fromAi(
        input(),
        output({
          sessions: [
            { name: 'A', reason: '', exercises: UPPER.map((k) => exercisePick(k)) },
            {
              name: 'B',
              reason: '',
              exercises: ['sentadilla', 'prensa'].map((k) => exercisePick(k)),
            },
          ],
        }),
      ),
    ).toBeNull();
    expect(fromAi(input(), output({ sessions: [] }))).toBeNull();
  });

  it('clamps every number to the bounds', () => {
    const result = fromAi(
      input(),
      output({
        sessions: [
          {
            name: 'Torso',
            reason: '',
            exercises: [
              exercisePick('press-banca', { sets: 8, repsMin: 2, repsMax: 30, restS: 10 }),
              exercisePick('remo-barra', { sets: 0, repsMin: 12, repsMax: 6, restS: 600 }),
              exercisePick('plancha', {
                repsMin: null,
                repsMax: null,
                durationS: 300,
                restS: null,
              }),
              exercisePick('jalon-pecho', { repsMin: 10, repsMax: null }),
            ],
          },
        ],
        schedule: [],
      }),
    )!;
    const [bench, row, plank, pulldown] = result.program.sessions[0]!.exercises;
    expect(bench).toMatchObject({ sets: 5, repsMin: 4, repsMax: 20, restS: 30 });
    expect(row).toMatchObject({ sets: 1, repsMin: 6, repsMax: 12, restS: 300 });
    expect(plank).toMatchObject({ repsMin: null, repsMax: null, durationS: 120, restS: 90 });
    expect(pulldown).toMatchObject({ repsMin: 10, repsMax: 10 });
  });

  it('applies the conservative bounds of a warning sign', () => {
    const i = input({
      flags: ['injury'],
      request: {
        injury: {
          bothering: true,
          areas: ['ankle_foot'],
          signs: ['swelling'],
          willSeeProfessional: true,
        },
      },
    });
    const result = fromAi(
      i,
      output({
        sessions: output().sessions.map((s) => ({
          ...s,
          exercises: s.exercises.map((e) => ({ ...e, sets: 5, repsMin: 5, repsMax: 6 })),
        })),
      }),
    )!;
    for (const e of result.program.sessions.flatMap((s) => s.exercises)) {
      expect(e.sets).toBeLessThanOrEqual(3);
      expect(e.repsMin).toBeGreaterThanOrEqual(8);
      expect(e.exerciseId).not.toBe(byKey.get('gemelos-pie')!.id);
    }
    expect(result.injury).toMatchObject({ outcome: 'see_professional', conservative: true });
  });

  it('trims each session to the minutes of its days (spec 010 time model)', () => {
    const short = strength(
      [
        [1, null],
        [4, null],
      ],
      30,
    );
    const result = fromAi(
      input({ activities: [short] }),
      output({
        sessions: [
          {
            name: 'A',
            reason: '',
            exercises: [...UPPER, ...LOWER].map((k) => exercisePick(k, { sets: 4 })),
          },
        ],
        schedule: [],
      }),
    );
    // 30 minutes or less: the first 4 exercises with 2 sets (spec 010 AC15).
    expect(result!.program.sessions[0]!.exercises.map((e) => e.sets)).toEqual([2, 2, 2, 2]);
  });

  it('keeps the weekly sets per muscle under the cap', () => {
    const six = strength(
      [1, 2, 3, 4, 5, 6].map((d) => [d, null]),
      90,
    );
    const result = fromAi(
      input({ activities: [six] }),
      output({
        sessions: [
          {
            name: 'Todo',
            reason: '',
            exercises: [...UPPER, 'sentadilla', 'peso-muerto-rumano'].map((k) =>
              exercisePick(k, { sets: 4 }),
            ),
          },
        ],
        schedule: [],
      }),
    );
    expect(result).not.toBeNull();
    if (result) {
      const placed = result.program.sessions.map(
        (s) => result.schedule.filter((d) => d.sessionId === s.id).length,
      );
      const sets = weeklyMuscleSets(
        result.program.sessions.map((s) =>
          s.exercises.map((e) => ({
            ...CATALOG.find((c) => c.id === e.exerciseId)!,
            sets: e.sets,
          })),
        ),
        placed,
      );
      expect(Math.max(...Object.values(sets))).toBeLessThanOrEqual(16);
    }
  });

  it('keeps at most sessionsMax sessions and counts the rest as dropped', () => {
    const extra = {
      name: 'C',
      reason: '',
      exercises: ['flexiones', 'remo-mancuerna', 'elevaciones-laterales'].map((k) =>
        exercisePick(k),
      ),
    };
    const two = strength([
      [1, null],
      [4, null],
    ]);
    const result = fromAi(
      input({ activities: [two] }),
      output({ sessions: [...output().sessions, extra] }),
    );
    expect(result?.program.sessions).toHaveLength(2);
    expect(result?.dropped).toBe(3);
  });

  it('moves the leg session off the day before a match (AC9)', () => {
    const thuFri = strength([
      [4, null],
      [5, null],
    ]);
    const result = fromAi(
      input({ activities: [thuFri, football] }),
      output({
        schedule: [
          { weekday: 4, session: 1 },
          { weekday: 5, session: 2 },
        ],
      }),
    )!;
    const friday = result.schedule.find((d) => d.weekday === 5)!;
    expect(result.program.sessions.find((s) => s.id === friday.sessionId)!.name).toBe('Torso');
    expect(result.notices).toEqual([]);
  });

  it('says so when the preference asks for more training than the week', () => {
    const result = fromAi(
      input({ request: { preference: 'quiero entrenar más días y doble sesión' } }),
      output(),
    )!;
    expect(result.notices).toEqual(['more_training_asked']);
  });

  it('names a blocked or empty program or session by default', () => {
    const result = fromAi(
      input(),
      output({
        name: 'Quema grasa total',
        sessions: [{ ...output().sessions[0]!, name: '  ' }, output().sessions[1]!],
      }),
    )!;
    expect(result.program.name).toBe('Programa con IA');
    expect(result.program.sessions[0]!.name).toBe('Sesión A');
  });
});

/** A stand-in catalog with every key of the templates (the real one is checked in @pt/db). */
function templateCatalog(): ProgramCatalogEntry[] {
  const rule = (key: string): [MuscleGroup[], BodyArea[], ExerciseTracking] => {
    if (key === 'plancha') return [['core'], [], 'duration'];
    if (/crunch/.test(key)) return [['core'], ['neck'], 'reps'];
    if (/sentadilla|prensa|zancada|extension-cuadriceps/.test(key))
      return [['quads'], ['hip', 'knee'], 'weight_reps'];
    if (/curl-femoral/.test(key)) return [['hamstrings'], ['knee'], 'weight_reps'];
    if (/peso-muerto|hip-thrust|puente/.test(key))
      return [['glutes'], ['hip', 'lower_back'], 'weight_reps'];
    if (/gemelos/.test(key)) return [['calves'], ['ankle_foot'], 'weight_reps'];
    if (/press|flexiones|fondos|aperturas/.test(key))
      return [['chest'], ['shoulder', 'elbow', 'wrist_hand'], 'weight_reps'];
    if (/remo|jalon|dominadas/.test(key)) return [['back'], ['elbow'], 'weight_reps'];
    if (/elevaciones|face-pull|pajaros/.test(key))
      return [['shoulders'], ['shoulder'], 'weight_reps'];
    if (/triceps/.test(key)) return [['triceps'], ['elbow'], 'weight_reps'];
    if (/curl/.test(key)) return [['biceps'], ['elbow'], 'weight_reps'];
    return [['full_body'], [], 'weight_reps'];
  };
  return routineExerciseKeys().map((key) => {
    const [muscles, areas, tracking] = rule(key);
    return ex(key, muscles, [], [], areas, tracking);
  });
}

describe('fallbackProgram (AC13)', () => {
  const ROUTINE_NAMES = {
    program: (key: string) => `Rutina ${key}`,
    session: (key: string) => `Sesión ${key}`,
  };
  const fallback = (i: WorkoutProgramAiInput) =>
    fallbackProgram({
      ...i,
      catalog: templateCatalog(),
      routineNames: ROUTINE_NAMES,
      newId: ids(),
    });

  it('is the starter routine for the same answers, placed on the gym days', () => {
    const result = fallback(input())!;
    expect(WorkoutProgramAiResultSchema.parse(result)).toEqual(result);
    expect(result.program.name).toBe('Rutina full-body-abc');
    expect(result.schedule.map((d) => d.weekday)).toEqual([1, 3, 5]);
    expect(new Set(result.schedule.map((d) => d.sessionId)).size).toBe(3);
    expect(result).toMatchObject({ reasons: [], summary: null, dropped: 0, daysChosen: false });
  });

  it('leaves out the exercises of the painful areas, and applies the conservative bounds', () => {
    const catalog = templateCatalog();
    const result = fallbackProgram({
      ...input({
        flags: ['injury'],
        request: {
          injury: {
            bothering: true,
            areas: ['ankle_foot'],
            signs: ['swelling'],
            willSeeProfessional: false,
          },
        },
      }),
      catalog,
      routineNames: ROUTINE_NAMES,
      newId: ids(),
    })!;
    const all = result.program.sessions.flatMap((s) => s.exercises);
    const areasOf = (id: string | null) => catalog.find((e) => e.id === id)!.loadAreas;
    expect(all.length).toBeGreaterThan(0);
    for (const e of all) {
      expect(areasOf(e.exerciseId)).not.toContain('ankle_foot');
      expect(e.sets).toBeLessThanOrEqual(3);
      if (e.repsMin !== null) expect(e.repsMin).toBeGreaterThanOrEqual(8);
    }
  });

  it('is null when a session would keep fewer than 3 exercises', () => {
    expect(
      fallback(
        input({
          flags: ['injury'],
          request: {
            equipment: 'bodyweight',
            injury: {
              bothering: true,
              areas: ['knee', 'shoulder', 'elbow', 'hip'],
              signs: [],
              willSeeProfessional: null,
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('is null when no program is offered', () => {
    expect(fallback(input({ flags: ['pregnancy'] }))).toBeNull();
    expect(fallback(input({ activities: [football] }))).toBeNull();
  });

  it('chooses the days itself for an activity without days', () => {
    const result = fallback(input({ activities: [strength([], 60, 2)] }))!;
    expect(result.daysChosen).toBe(true);
    expect(result.schedule.map((d) => d.weekday)).toEqual([1, 5]);
  });
});
