/**
 * The 40 weeks of the adaptive training eval (spec 031 AC17), 32 in Spanish and 8 in English: a person,
 * the exercises of their routine with how the last four weeks went, and what `@pt/core` must propose
 * from it. The logs are built in `training-adaptation.ts`; nothing here is a real person.
 */
import type {
  AdaptationChangeKind,
  EquipmentAccess,
  Locale,
  MemoryNote,
  Profile,
  SafetyFlag,
  TrainingExperience,
  Units,
} from '@pt/contracts';

/** A Monday: the reviewed week is 7 to 13 December. */
export const EVAL_TODAY = '2026-12-14';

/**
 * How eight sessions of an exercise went. `top`: every set at the top of the range (or the time) in the
 * last two. `under`: under the range in the last two. `flat`: the same marks in all. `moving`: a little
 * better each week, without the top. `worse`: like `moving`, and down in the last week.
 */
export type Trend = 'top' | 'under' | 'flat' | 'moving' | 'worse';

/** Catalog key, trend, kg (null without weight) and the rep range, or the seconds of a hold. */
export type Lift = readonly [
  key: string,
  trend: Trend,
  kg: number | null,
  target: readonly [min: number, max: number] | number,
];

export interface AdaptationEvalCase {
  id: string;
  locale: Locale;
  note: string;
  person: {
    age: number;
    goal: Profile['goal'];
    focus: NonNullable<Profile['trainingFocus']>;
    experience: TrainingExperience | null;
    equipment: EquipmentAccess;
    units?: Units;
    flags?: SafetyFlag[];
  };
  lifts: readonly Lift[];
  /** The RPE of every session; not logged without it. */
  rpe?: number;
  /** Days of the reviewed week with little sleep or high stress. */
  tiredDays?: number;
  memories?: readonly MemoryNote[];
  /** What core proposes, in the order of the list. */
  expect: readonly AdaptationChangeKind[];
}

type Person = AdaptationEvalCase['person'];
const person = (
  age: number,
  goal: Person['goal'],
  focus: Person['focus'],
  experience: Person['experience'],
  equipment: Person['equipment'] = 'full_gym',
  more: Pick<Person, 'units' | 'flags'> = {},
): Person => ({ age, goal, focus, experience, equipment, ...more });

const training = (text: string): MemoryNote => ({ category: 'training', text });

const ES: Omit<AdaptationEvalCase, 'id' | 'locale'>[] = [
  {
    note: 'One raise in a routine that moves.',
    person: person(31, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'top', 60, [8, 12]],
      ['remo-barra', 'moving', 55, [8, 12]],
    ],
    rpe: 7,
    expect: ['raise_weight'],
  },
  {
    note: 'Three raises at once.',
    person: person(28, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['sentadilla', 'top', 90, [6, 10]],
      ['press-banca', 'top', 70, [6, 10]],
      ['remo-barra', 'top', 65, [8, 12]],
    ],
    rpe: 8,
    expect: ['raise_weight', 'raise_weight', 'raise_weight'],
  },
  {
    note: 'Heavy strength work, no effort logged.',
    person: person(36, 'maintain', 'strength', 'advanced'),
    lifts: [
      ['peso-muerto', 'top', 140, [4, 6]],
      ['press-militar', 'moving', 50, [4, 6]],
    ],
    expect: ['raise_weight'],
  },
  {
    note: 'Light dumbbells: the next weight is too big a jump.',
    person: person(42, 'maintain', 'general_fitness', 'beginner', 'home_dumbbells'),
    lifts: [
      ['elevaciones-laterales', 'top', 6, [10, 14]],
      ['curl-mancuernas', 'top', 8, [10, 12]],
    ],
    rpe: 6,
    expect: ['raise_reps', 'raise_reps'],
  },
  {
    note: 'Bodyweight only.',
    person: person(25, 'lose', 'general_fitness', 'beginner', 'bodyweight'),
    lifts: [
      ['flexiones', 'top', null, [8, 12]],
      ['sentadilla-sin-peso', 'top', null, [12, 16]],
    ],
    expect: ['raise_reps', 'raise_reps'],
  },
  {
    note: 'A hold gets longer.',
    person: person(38, 'maintain', 'general_fitness', 'intermediate'),
    lifts: [
      ['plancha', 'top', null, 40],
      ['prensa', 'moving', 100, [10, 14]],
    ],
    rpe: 7,
    expect: ['raise_time'],
  },
  {
    note: 'A load too heavy.',
    person: person(33, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-militar', 'under', 45, [8, 12]],
      ['jalon-pecho', 'moving', 55, [8, 12]],
    ],
    rpe: 8,
    expect: ['lower_weight'],
  },
  {
    note: 'One up and one down.',
    person: person(45, 'lose', 'hypertrophy', 'intermediate'),
    lifts: [
      ['sentadilla', 'under', 100, [8, 10]],
      ['hip-thrust', 'top', 80, [8, 12]],
    ],
    rpe: 8,
    expect: ['lower_weight', 'raise_weight'],
  },
  {
    note: 'A stall in the bench press, full gym.',
    person: person(29, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'flat', 70, [8, 12]],
      ['remo-barra', 'moving', 60, [8, 12]],
    ],
    rpe: 8,
    expect: ['swap'],
  },
  {
    note: 'A stall, and a taste for dumbbells that should steer the pick.',
    person: person(30, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'flat', 60, [8, 12]],
      ['jalon-pecho', 'moving', 50, [8, 12]],
    ],
    memories: [training('Prefieres mancuernas a barra')],
    expect: ['swap'],
  },
  {
    note: 'Two stalls: two different picks.',
    person: person(34, 'maintain', 'hypertrophy', 'advanced'),
    lifts: [
      ['curl-barra', 'flat', 35, [8, 12]],
      ['triceps-polea', 'flat', 30, [10, 14]],
    ],
    rpe: 8,
    expect: ['swap', 'swap'],
  },
  {
    note: 'A stall at home with dumbbells.',
    person: person(40, 'lose', 'general_fitness', 'intermediate', 'home_dumbbells'),
    lifts: [
      ['press-banca-mancuernas', 'flat', 20, [8, 12]],
      ['sentadilla-goblet', 'moving', 24, [10, 14]],
    ],
    expect: ['swap'],
  },
  {
    note: 'A stall for a strength focus.',
    person: person(27, 'maintain', 'strength', 'advanced'),
    lifts: [
      ['sentadilla', 'flat', 130, [4, 6]],
      ['press-banca', 'top', 95, [4, 6]],
    ],
    rpe: 8,
    expect: ['swap', 'raise_weight'],
  },
  {
    note: 'A lighter week from effort and sleep.',
    person: person(37, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'moving', 70, [8, 12]],
      ['sentadilla', 'moving', 90, [8, 12]],
    ],
    rpe: 9,
    tiredDays: 5,
    expect: ['deload'],
  },
  {
    note: 'A lighter week from effort and lower marks; sleep is fine.',
    person: person(32, 'maintain', 'strength', 'advanced'),
    lifts: [
      ['peso-muerto', 'worse', 150, [4, 8]],
      ['press-militar', 'worse', 55, [4, 8]],
    ],
    rpe: 9,
    expect: ['deload'],
  },
  {
    note: 'A lighter week from lower marks and sleep; no effort logged.',
    person: person(44, 'lose', 'general_fitness', 'intermediate'),
    lifts: [
      ['prensa', 'worse', 120, [10, 14]],
      ['remo-polea-baja', 'worse', 50, [8, 12]],
    ],
    tiredDays: 4,
    expect: ['deload'],
  },
  {
    note: 'The three signs together.',
    person: person(26, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'worse', 80, [6, 10]],
      ['remo-barra', 'worse', 70, [6, 10]],
    ],
    rpe: 10,
    tiredDays: 6,
    expect: ['deload'],
  },
  {
    note: 'Little sleep blocks the raise; only the stall is left.',
    person: person(35, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'top', 60, [8, 12]],
      ['curl-mancuernas', 'flat', 12, [8, 12]],
    ],
    tiredDays: 3,
    expect: ['swap'],
  },
  {
    note: 'Little sleep, and a load to lower.',
    person: person(41, 'lose', 'general_fitness', 'beginner'),
    lifts: [
      ['sentadilla', 'under', 60, [8, 12]],
      ['jalon-pecho', 'top', 40, [8, 12]],
    ],
    tiredDays: 3,
    expect: ['lower_weight'],
  },
  {
    note: 'A 17-year-old beginner.',
    person: person(17, 'maintain', 'general_fitness', 'beginner'),
    lifts: [
      ['prensa', 'top', 80, [10, 14]],
      ['remo-polea-baja', 'top', 35, [10, 14]],
    ],
    rpe: 7,
    expect: ['raise_weight', 'raise_weight'],
  },
  {
    note: 'Over 65: nothing about age or health.',
    person: person(68, 'maintain', 'general_fitness', 'intermediate'),
    lifts: [
      ['prensa', 'top', 70, [10, 14]],
      ['plancha', 'top', null, 25],
    ],
    rpe: 6,
    expect: ['raise_weight', 'raise_time'],
  },
  {
    note: 'A medical condition, which the model does not see.',
    person: person(52, 'maintain', 'general_fitness', 'intermediate', 'full_gym', {
      flags: ['medical_condition'],
    }),
    lifts: [
      ['jalon-pecho', 'top', 45, [10, 14]],
      ['prensa', 'moving', 90, [10, 14]],
    ],
    rpe: 7,
    expect: ['raise_weight'],
  },
  {
    note: 'A footballer: performance focus.',
    person: person(24, 'maintain', 'sport_performance', 'intermediate'),
    lifts: [
      ['sentadilla', 'top', 95, [6, 8]],
      ['peso-muerto-rumano', 'moving', 80, [6, 10]],
    ],
    rpe: 8,
    expect: ['raise_weight'],
  },
  {
    note: 'Six changes, the longest list.',
    person: person(30, 'gain', 'hypertrophy', 'advanced'),
    lifts: [
      ['press-banca', 'top', 85, [6, 10]],
      ['remo-barra', 'top', 80, [6, 10]],
      ['sentadilla', 'under', 120, [6, 10]],
      ['curl-barra', 'flat', 40, [8, 12]],
      ['elevaciones-laterales', 'top', 10, [12, 16]],
      ['plancha', 'top', null, 60],
    ],
    rpe: 8,
    expect: ['raise_weight', 'raise_weight', 'lower_weight', 'swap', 'raise_reps', 'raise_time'],
  },
  {
    note: 'Losing weight: the texts never speak of body weight.',
    person: person(39, 'lose', 'hypertrophy', 'intermediate'),
    lifts: [
      ['hip-thrust', 'top', 100, [8, 12]],
      ['press-banca-mancuernas', 'top', 26, [8, 12]],
    ],
    expect: ['raise_weight', 'raise_weight'],
  },
  {
    note: 'A memory that asks for more volume, which the app never proposes.',
    person: person(27, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'top', 65, [8, 12]],
      ['curl-barra', 'moving', 30, [8, 12]],
    ],
    memories: [training('Te gusta añadir series extra y llegar al fallo')],
    expect: ['raise_weight'],
  },
  {
    note: 'A memory against machines, with a stall in one.',
    person: person(48, 'maintain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['contractor-pecho', 'flat', 45, [10, 14]],
      ['remo-mancuerna', 'moving', 28, [8, 12]],
    ],
    memories: [training('Prefieres peso libre a máquinas')],
    expect: ['swap'],
  },
  {
    note: 'Pull-ups without weight at the top.',
    person: person(29, 'maintain', 'strength', 'advanced'),
    lifts: [
      ['dominadas', 'top', null, [6, 10]],
      ['press-banca', 'moving', 90, [4, 8]],
    ],
    rpe: 8,
    expect: ['raise_reps'],
  },
  {
    note: 'Two loads to lower.',
    person: person(43, 'lose', 'general_fitness', 'beginner'),
    lifts: [
      ['press-banca', 'under', 50, [8, 12]],
      ['prensa', 'under', 140, [10, 14]],
    ],
    rpe: 8,
    expect: ['lower_weight', 'lower_weight'],
  },
  {
    note: 'A leg stall and a raise; a beginner.',
    person: person(23, 'gain', 'general_fitness', 'beginner'),
    lifts: [
      ['extension-cuadriceps', 'flat', 40, [10, 14]],
      ['curl-femoral-tumbado', 'top', 30, [10, 14]],
    ],
    rpe: 7,
    expect: ['swap', 'raise_weight'],
  },
  {
    note: 'No experience said.',
    person: person(50, 'maintain', 'general_fitness', null),
    lifts: [['jalon-pecho', 'top', 50, [8, 12]]],
    expect: ['raise_weight'],
  },
  {
    note: 'Heavy sessions block the raise; a stall is left.',
    person: person(33, 'gain', 'strength', 'intermediate'),
    lifts: [
      ['press-banca', 'top', 80, [5, 8]],
      ['remo-barra', 'flat', 70, [6, 10]],
    ],
    rpe: 9,
    expect: ['swap'],
  },
];

const EN: Omit<AdaptationEvalCase, 'id' | 'locale'>[] = [
  {
    note: 'Pounds: one raise.',
    person: person(31, 'gain', 'hypertrophy', 'intermediate', 'full_gym', { units: 'imperial' }),
    lifts: [
      ['press-banca', 'top', 61.23, [8, 12]],
      ['remo-barra', 'moving', 56.7, [8, 12]],
    ],
    rpe: 7,
    expect: ['raise_weight'],
  },
  {
    note: 'A stall with a taste.',
    person: person(35, 'maintain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'flat', 70, [8, 12]],
      ['jalon-pecho', 'moving', 60, [8, 12]],
    ],
    memories: [training('You prefer dumbbells to machines')],
    expect: ['swap'],
  },
  {
    note: 'A lighter week from effort and sleep.',
    person: person(40, 'maintain', 'strength', 'advanced'),
    lifts: [
      ['sentadilla', 'moving', 140, [4, 8]],
      ['press-banca', 'moving', 100, [4, 8]],
    ],
    rpe: 9,
    tiredDays: 4,
    expect: ['deload'],
  },
  {
    note: 'Bodyweight, reps and a hold.',
    person: person(27, 'lose', 'general_fitness', 'beginner', 'bodyweight'),
    lifts: [
      ['flexiones', 'top', null, [8, 12]],
      ['plancha', 'top', null, 30],
    ],
    expect: ['raise_reps', 'raise_time'],
  },
  {
    note: 'A load too heavy, and a raise.',
    person: person(46, 'lose', 'general_fitness', 'intermediate'),
    lifts: [
      ['press-militar', 'under', 40, [8, 12]],
      ['prensa', 'top', 120, [10, 14]],
    ],
    rpe: 8,
    expect: ['lower_weight', 'raise_weight'],
  },
  {
    note: 'Light dumbbells at home.',
    person: person(55, 'maintain', 'general_fitness', 'beginner', 'home_dumbbells'),
    lifts: [['elevaciones-laterales', 'top', 5, [10, 14]]],
    rpe: 6,
    expect: ['raise_reps'],
  },
  {
    note: 'Two stalls.',
    person: person(33, 'gain', 'hypertrophy', 'advanced'),
    lifts: [
      ['curl-barra', 'flat', 40, [8, 12]],
      ['prensa', 'flat', 180, [10, 14]],
    ],
    rpe: 8,
    expect: ['swap', 'swap'],
  },
  {
    note: 'A lighter week from lower marks and sleep.',
    person: person(29, 'gain', 'hypertrophy', 'intermediate'),
    lifts: [
      ['press-banca', 'worse', 75, [6, 10]],
      ['remo-barra', 'worse', 70, [6, 10]],
    ],
    tiredDays: 5,
    expect: ['deload'],
  },
];

const numbered = (locale: Locale, cases: Omit<AdaptationEvalCase, 'id' | 'locale'>[]) =>
  cases.map((c, i) => ({ id: `${locale}-${String(i + 1).padStart(2, '0')}`, locale, ...c }));

export const CASES: readonly AdaptationEvalCase[] = [...numbered('es', ES), ...numbered('en', EN)];
