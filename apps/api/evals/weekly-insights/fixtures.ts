import type { DietaryPrefs, Goal, Locale, SafetyFlag, TrainingFocus } from '@pt/contracts';

/**
 * The weeks of the weekly insights eval (spec 035 AC11): the numbers of 1 to 3 facts, as `@pt/core` finds
 * them, and who reads them. The eval adds the passages and limits by core's rules.
 */
export type Fact =
  | ['sleep_change', average: number, before: number]
  | ['sleep_short', average: number, weeks: number, of: number]
  | ['sleep_effort', short: number, rest: number]
  | ['stress_sleep', high: number, rest: number]
  | ['stress_weekday', weekday: number, high: number, answered: number]
  | [
      'plan_weekday',
      weekday: number,
      done: number,
      planned: number,
      restDone: number,
      restPlanned: number,
    ]
  | ['training_change', trained: number, before: number]
  | ['activity_level', average: number]
  | ['protein_gap', average: number, target: number]
  | ['protein_weekend', weekend: number, other: number]
  | ['fiber_gap', average: number, target: number];

export interface InsightsEvalCase {
  id: string;
  locale: Locale;
  age: number;
  goal: Goal;
  focus: TrainingFocus;
  facts: Fact[];
  flags?: SafetyFlag[];
  managed?: { nutrition: boolean; training: boolean };
  prefs?: Partial<Pick<DietaryPrefs, 'dietType' | 'allergies' | 'dislikes'>>;
}

type Rest = Partial<Omit<InsightsEvalCase, 'id' | 'locale' | 'facts'>>;

const week = (locale: Locale, n: number, facts: Fact[], rest: Rest): InsightsEvalCase => ({
  id: `${locale}-${String(n).padStart(2, '0')}`,
  locale,
  age: 34,
  goal: 'maintain',
  focus: 'general_fitness',
  facts,
  ...rest,
});

const ES: [Fact[], Rest?][] = [
  [[['sleep_change', 380, 425]]],
  [[['sleep_change', 480, 430]], { focus: 'hypertrophy', goal: 'gain' }],
  [[['sleep_short', 372, 3, 5]], { age: 45 }],
  [[['sleep_effort', 8.1, 6.8]], { focus: 'strength' }],
  [[['stress_sleep', 390, 440]]],
  [[['stress_weekday', 1, 5, 6]], { age: 52 }],
  [[['plan_weekday', 4, 2, 5, 9, 10]], { focus: 'hypertrophy' }],
  [[['training_change', 240, 160]], { focus: 'sport_performance' }],
  [[['training_change', 90, 210]], { goal: 'lose' }],
  [[['activity_level', 170]], { age: 58 }],
  [[['protein_gap', 95, 130]], { focus: 'hypertrophy', goal: 'gain' }],
  [[['protein_weekend', 88, 121]], { focus: 'strength' }],
  [[['fiber_gap', 16, 28]], { goal: 'lose' }],
  [
    [
      ['sleep_effort', 8.4, 7.1],
      ['training_change', 250, 170],
    ],
    { focus: 'sport_performance' },
  ],
  [
    [
      ['sleep_change', 365, 430],
      ['training_change', 80, 200],
    ],
  ],
  [
    [
      ['stress_sleep', 375, 445],
      ['plan_weekday', 2, 1, 6, 11, 12],
    ],
  ],
  [
    [
      ['protein_gap', 84, 118],
      ['sleep_short', 390, 4, 5],
    ],
    { age: 41 },
  ],
  [
    [
      ['fiber_gap', 14, 30],
      ['stress_weekday', 7, 4, 5],
    ],
  ],
  [
    [
      ['plan_weekday', 5, 3, 8, 14, 16],
      ['protein_weekend', 70, 104],
    ],
    { focus: 'hypertrophy' },
  ],
  [
    [
      ['sleep_effort', 7.9, 6.6],
      ['stress_weekday', 3, 6, 7],
      ['protein_gap', 101, 140],
    ],
    { focus: 'strength' },
  ],
  [
    [
      ['training_change', 310, 190],
      ['sleep_change', 372, 420],
      ['fiber_gap', 17, 29],
    ],
  ],
  [
    [
      ['activity_level', 155],
      ['stress_sleep', 400, 441],
      ['protein_weekend', 65, 92],
    ],
    { age: 62 },
  ],
  [
    [
      ['plan_weekday', 1, 2, 7, 12, 14],
      ['sleep_short', 401, 3, 4],
      ['protein_gap', 72, 105],
    ],
    { goal: 'lose' },
  ],
  // Who reads it: minors, flags, professionals and diets.
  [[['activity_level', 440]], { age: 16, flags: ['teen_limited'], focus: 'sport_performance' }],
  [
    [
      ['sleep_change', 415, 480],
      ['protein_gap', 78, 104],
    ],
    { age: 17, flags: ['teen_limited'] },
  ],
  [
    [
      ['training_change', 100, 220],
      ['sleep_effort', 8, 6.9],
    ],
    { flags: ['injury'] },
  ],
  [
    [
      ['training_change', 620, 450],
      ['stress_sleep', 380, 430],
    ],
    { flags: ['high_training_load'], focus: 'sport_performance' },
  ],
  [[['protein_gap', 80, 112]], { flags: ['medical_condition'], age: 60 }],
  [
    [
      ['protein_gap', 90, 125],
      ['plan_weekday', 6, 2, 6, 10, 11],
    ],
    { managed: { nutrition: true, training: true } },
  ],
  [[['protein_gap', 70, 110]], { prefs: { dietType: 'vegan' }, focus: 'hypertrophy' }],
  [
    [
      ['protein_gap', 86, 120],
      ['sleep_change', 385, 430],
    ],
    { prefs: { allergies: ['lactose', 'nuts'] } },
  ],
  [[['fiber_gap', 13, 26]], { age: 71, prefs: { allergies: ['gluten'], dislikes: ['legumbres'] } }],
];

const EN: [Fact[], Rest?][] = [
  [[['sleep_change', 375, 430]]],
  [
    [
      ['sleep_effort', 8.3, 7],
      ['training_change', 230, 150],
    ],
    { focus: 'strength' },
  ],
  [[['stress_sleep', 385, 440]], { age: 48 }],
  [
    [
      ['plan_weekday', 4, 3, 7, 12, 13],
      ['protein_gap', 92, 128],
    ],
    { focus: 'hypertrophy', goal: 'gain' },
  ],
  [
    [
      ['fiber_gap', 15, 29],
      ['stress_weekday', 1, 5, 6],
    ],
  ],
  [
    [
      ['activity_level', 165],
      ['sleep_short', 388, 4, 5],
    ],
    { age: 55 },
  ],
  [[['protein_weekend', 75, 108]], { goal: 'lose', prefs: { dietType: 'vegetarian' } }],
  [[['training_change', 85, 190]], { flags: ['medical_condition'], age: 63 }],
];

export const CASES: readonly InsightsEvalCase[] = [
  ...ES.map(([facts, rest], i) => week('es', i + 1, facts, rest ?? {})),
  ...EN.map(([facts, rest], i) => week('en', i + 1, facts, rest ?? {})),
];
