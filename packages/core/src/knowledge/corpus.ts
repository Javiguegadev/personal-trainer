import type { KnowledgeSourceId, KnowledgeTopic, SafetyFlag } from '@pt/contracts';
import { GUIDELINES, type GuidelinePassage } from '../assistant/guidelines';
import { WEIGHT_TREND_RULES } from '../weight/trend';

/**
 * `guidelines-v2` (spec 029): `guidelines-v1` unchanged (same ids, texts and numbers) plus the passages
 * an AI workout program (030) and the coach chat (033) need. It is read on demand with `get_guideline`
 * (`searchGuidelines`), never placed whole in a prompt. Each passage is an English summary in our own
 * words, written from the source's PubMed abstract or open-access text, with the numbers it states
 * listed apart (AC3) so `core` can check the numbers of an output that cites it (AC10). Every passage
 * is PROVISIONAL until the professional review (AC13).
 */
export const KNOWLEDGE_VERSION = 'guidelines-v2';

export interface KnowledgePassage {
  /** `g-<topic>-<two digits>`. */
  id: string;
  topic: KnowledgeTopic;
  sourceId: KnowledgeSourceId;
  /** An English summary in our words. */
  text: string;
  /** Every number the text states (a test checks they are the same). */
  numbers: readonly number[];
  /** 3 to 12 English words or phrases the search matches (AC1). */
  keywords: readonly string[];
  /** The safety flags this passage is never given to (AC4, AC5). */
  withheldFrom: readonly SafetyFlag[];
  /** A line the reader must get with the passage (AC4, AC6); null when there is none. */
  caution: string | null;
}

// ── Who a passage is withheld from ─────────────────────────────────────────────────────────────────

/**
 * An energy deficit, weight loss or "cutting" (AC5), also withheld from adolescents and pregnancy: the
 * app sets no deficit for them (g-targets-06; decided with the human on 2026-12-17).
 */
export const DEFICIT_WITHHELD: readonly SafetyFlag[] = [
  'ed_soft_stop',
  'low_bmi',
  'low_target_bmi',
  'teen_limited',
  'pregnancy',
];
/** Every passage of `bodycomp` (AC5). */
export const BODYCOMP_WITHHELD: readonly SafetyFlag[] = [
  'ed_soft_stop',
  'low_bmi',
  'low_target_bmi',
];
/** Supplements are for adults without a declared condition (AC4). */
export const SUPPLEMENT_WITHHELD: readonly SafetyFlag[] = [
  'teen_limited',
  'pregnancy',
  'medical_condition',
];
/**
 * With `ed_soft_stop`, no passage on energy, targets, reviews or weight either, as the questions
 * assistant does (spec 015 AC14).
 */
const NUMBER_TOPICS_WITHHELD: readonly SafetyFlag[] = ['ed_soft_stop'];
const NUMBER_TOPICS: readonly KnowledgeTopic[] = ['energy', 'targets', 'review', 'weight'];

/** The v1 passages about losing weight (the assistant's own list, plus the protein one). */
const V1_DEFICIT_PASSAGES: readonly string[] = [
  'g-protein-03',
  'g-targets-03',
  'g-review-02',
  'g-weight-01',
  'g-lowbmi-01',
  'g-lowbmi-02',
];

export const KNOWLEDGE_CAUTIONS = {
  /** AC4. */
  supplement: 'Talk to a doctor or a dietitian before taking it.',
  /** AC6. */
  pregnancy: 'What suits each pregnancy is for the midwife or doctor to say.',
  aging: 'A doctor or an exercise professional can say what suits each person.',
  youth: 'Young people should train under qualified instruction and supervision.',
} as const;

// ── v1, with its keywords ──────────────────────────────────────────────────────────────────────────

/** The search words of the v1 passages (v1 itself has none: it goes whole into the prompt). */
const V1_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  'g-energy-01': [
    'resting energy',
    'basal metabolic rate',
    'bmr',
    'mifflin st jeor',
    'equation',
    'calories at rest',
  ],
  'g-energy-02': [
    'physical activity level',
    'pal',
    'daily energy needs',
    'tdee',
    'activity multiplier',
    'sedentary',
  ],
  'g-energy-03': ['energy requirement', 'energy balance', 'maintenance calories', 'stable weight'],
  'g-training-01': [
    'met',
    'metabolic equivalent',
    'exercise intensity',
    'light moderate vigorous',
    'energy cost',
  ],
  'g-training-02': [
    'met',
    'calories burned lifting',
    'weight training energy cost',
    'bodybuilding',
    'powerlifting',
  ],
  'g-protein-01': [
    'daily protein',
    'protein per kg',
    'protein intake',
    'build muscle',
    'how much protein',
  ],
  'g-protein-02': [
    'protein per meal',
    'protein distribution',
    'protein supplements',
    'whole foods',
    'spread protein',
  ],
  'g-protein-03': [
    'protein while dieting',
    'weight loss',
    'lean mass',
    'cutting',
    'higher protein',
  ],
  'g-protein-04': [
    'protein plateau',
    'muscle gain',
    'protein supplementation',
    'upper limit of benefit',
    'meta-analysis',
  ],
  'g-protein-05': ['protein supplementation', 'age', 'trained lifters', 'training drives gains'],
  'g-protein-06': [
    'protein requirement',
    'population reference intake',
    'minimum protein',
    'high protein safety',
    'upper limit',
  ],
  'g-carbs-01': [
    'carbohydrate per kg',
    'daily carbs',
    'endurance training',
    'training load',
    'fueling',
  ],
  'g-carbs-02': [
    'carbs during exercise',
    'carbohydrate per hour',
    'long sessions',
    'sports drink',
    'gels',
  ],
  'g-carbs-03': ['carb periodization', 'hard days', 'easy days', 'match carbs to training'],
  'g-carbs-04': ['carbohydrate share', 'percent of energy', 'macronutrient distribution'],
  'g-fiber-01': ['fibre', 'fiber intake', 'bowel function', 'heart disease', 'diabetes risk'],
  'g-fiber-02': ['fibre sources', 'whole grains', 'pulses', 'vegetables', 'fruit', 'nuts'],
  'g-fat-01': ['fat intake', 'dietary fat', 'percent of energy', 'macronutrient distribution'],
  'g-fat-02': ['saturated fat', 'trans fat', 'omega fats', 'epa', 'dha', 'fish oil'],
  'g-fat-03': [
    'low fat diet',
    'minimum fat',
    'athletes',
    'fat-soluble vitamins',
    'essential fatty acids',
  ],
  'g-water-01': ['daily water', 'fluid intake', 'litres per day', 'drinks and food', 'water needs'],
  'g-water-02': ['water in hot weather', 'heat', 'sweat', 'more water when training'],
  'g-water-03': [
    'sweat loss',
    'rehydration after exercise',
    'dehydration',
    'hyponatremia',
    'drinking too much',
  ],
  'g-activity-01': [
    'aerobic activity',
    'cardio minutes',
    'weekly activity',
    'who guidelines',
    'adults',
  ],
  'g-activity-02': [
    'muscle strengthening',
    'strength training days',
    'who guidelines',
    'major muscle groups',
  ],
  'g-activity-03': ['more activity', 'sitting time', 'sedentary behaviour', 'extra benefits'],
  'g-activity-04': ['older adults', 'balance', 'falls prevention', 'seniors', 'aged 65'],
  'g-activity-05': ['children', 'adolescents', 'kids activity', 'teenagers', 'daily activity'],
  'g-resistance-01': ['rest between sets', 'rest periods', 'rest intervals', 'compound lifts'],
  'g-resistance-02': [
    'hypertrophy loads',
    'muscle growth',
    'repetitions',
    'sets per exercise',
    'beginners',
  ],
  'g-resistance-03': [
    'strength loads',
    'percentage of one rep max',
    'novice strength',
    'heavy loads',
  ],
  'g-resistance-04': [
    'training days per week',
    'full body',
    'split routine',
    'beginner intermediate advanced',
  ],
  'g-resistance-05': [
    'progressive overload',
    'increase weight',
    'load progression',
    'when to add weight',
  ],
  'g-sleep-01': ['sleep hours', 'how much sleep', 'sleep duration', 'adults'],
  'g-sleep-02': ['short sleep', 'sleep deprivation', 'performance', 'immune function'],
  'g-sleep-03': ['long sleep', 'sleep debt', 'illness', 'young adults'],
  'g-lowbmi-01': ['low bmi', 'underweight', 'malnutrition', 'no deficit'],
  'g-lowbmi-02': ['unintentional weight loss', 'malnutrition criteria', 'health professional'],
  'g-targets-01': [
    'how calories are calculated',
    'activity factor',
    'job factor',
    'energy estimate',
    'calorie target',
  ],
  'g-targets-02': ['training factor', 'planned activities', 'met', 'exercise calories'],
  'g-targets-03': ['calorie deficit', 'weight loss target', 'cutting', 'deficit size'],
  'g-targets-04': ['calorie surplus', 'weight gain target', 'bulking', 'surplus size'],
  'g-targets-05': ['calorie floor', 'minimum calories', 'lowest target'],
  'g-targets-06': ['no deficit', 'minors', 'pregnancy', 'eating disorder', 'safety rules'],
  'g-targets-07': ['protein target', 'protein by goal', 'reference weight', 'training focus'],
  'g-targets-08': ['fat target', 'fibre target', 'carbs fill the rest', 'macro split'],
  'g-targets-09': [
    'sport carbs minimum',
    'carbohydrate floor',
    'sport performance',
    'training minutes',
  ],
  'g-review-01': ['weekly review', 'weigh-ins', 'food logging', 'adjust calories'],
  'g-review-02': ['rate of weight change', 'losing fast', 'losing slowly', 'weekly change'],
  'g-review-03': ['review proposal', 'calorie adjustment', 'calibration', 'step change'],
  'g-readiness-01': ['readiness', 'check-in', 'sleep and stress', 'low day', 'reduced day'],
  'g-readiness-02': ['reduced session', 'fewer sets', 'low readiness', 'easy pace'],
  'g-weight-01': ['weight trend', 'average weight', 'losing fast notice', 'weigh-ins'],
};

function v1Withheld(p: GuidelinePassage): readonly SafetyFlag[] {
  if (V1_DEFICIT_PASSAGES.includes(p.id)) return DEFICIT_WITHHELD;
  if (NUMBER_TOPICS.includes(p.topic)) return NUMBER_TOPICS_WITHHELD;
  return [];
}

const fromV1 = (p: GuidelinePassage): KnowledgePassage => ({
  id: p.id,
  topic: p.topic,
  sourceId: p.sourceId,
  text: p.text,
  numbers: p.numbers,
  keywords: V1_KEYWORDS[p.id] ?? [],
  withheldFrom: v1Withheld(p),
  caution: null,
});

// ── New in v2 ──────────────────────────────────────────────────────────────────────────────────────

const passage = (
  id: string,
  topic: KnowledgeTopic,
  sourceId: KnowledgeSourceId,
  text: string,
  numbers: readonly number[],
  keywords: readonly string[],
  options: { withheldFrom?: readonly SafetyFlag[]; caution?: string } = {},
): KnowledgePassage => ({
  id,
  topic,
  sourceId,
  text,
  numbers,
  keywords,
  withheldFrom: options.withheldFrom ?? [],
  caution: options.caution ?? null,
});

const deficit = { withheldFrom: DEFICIT_WITHHELD };
const supplement = { withheldFrom: SUPPLEMENT_WITHHELD, caution: KNOWLEDGE_CAUTIONS.supplement };
const pregnancy = { caution: KNOWLEDGE_CAUTIONS.pregnancy };
const aging = { caution: KNOWLEDGE_CAUTIONS.aging };
const youth = { caution: KNOWLEDGE_CAUTIONS.youth };

const NEW_PASSAGES: readonly KnowledgePassage[] = [
  // Volume
  passage(
    'g-volume-01',
    'volume',
    'schoenfeld_volume_2017',
    'A meta-analysis of 15 studies (34 training groups) found a graded dose-response: more weekly sets of resistance training led to more muscle growth.',
    [15, 34],
    [
      'weekly sets',
      'training volume',
      'sets per muscle',
      'dose response',
      'hypertrophy',
      'muscle growth',
      'how many sets',
    ],
  ),
  passage(
    'g-volume-02',
    'volume',
    'schoenfeld_volume_2017',
    'In that analysis each extra weekly set was linked with about 0.37% more gain in muscle size, and the higher-volume groups of each study gained about 3.9% more than the lower-volume ones.',
    [0.37, 3.9],
    ['extra set', 'more volume', 'muscle size', 'higher volume', 'volume effect'],
  ),
  passage(
    'g-volume-03',
    'volume',
    'schoenfeld_volume_2017',
    'The same analysis grouped the weekly sets per muscle as under 5, 5 to 9, and 10 or more; growth tended to rise across these groups, but the difference was only a trend, not a clear result.',
    [5, 9, 10],
    [
      'sets per week',
      'ten sets',
      'minimum volume',
      'volume ranges',
      'low volume',
      'moderate volume',
    ],
  ),
  passage(
    'g-volume-04',
    'volume',
    'acsm_progression_2009',
    'For muscle growth ACSM recommends higher-volume programs with several sets per exercise, using loads of 1 to 12 repetition maximum (RM) in a periodized way, mostly in the 6 to 12 RM zone, with 1 to 2 minutes of rest between sets.',
    [1, 12, 6, 2],
    [
      'multiple sets',
      'hypertrophy program',
      'acsm',
      'rep range',
      'rest for hypertrophy',
      'bodybuilding',
    ],
  ),
  // Frequency
  passage(
    'g-frequency-01',
    'frequency',
    'schoenfeld_frequency_2016',
    'A meta-analysis of 10 studies that compared training a muscle 1 to 3 days a week, with the same weekly volume, found that twice a week gave more growth than once. The authors infer that major muscle groups should be trained at least twice a week for the most growth.',
    [10, 1, 3],
    [
      'training frequency',
      'times per week',
      'twice a week',
      'per muscle group',
      'how often',
      'hypertrophy',
    ],
  ),
  passage(
    'g-frequency-02',
    'frequency',
    'schoenfeld_frequency_2016',
    'That analysis could not tell whether training a muscle three times a week beats twice. The average effect on growth was 0.49 with the higher frequency against 0.30 with the lower one.',
    [0.49, 0.3],
    ['three times a week', 'frequency comparison', 'effect size', 'muscle frequency'],
  ),
  passage(
    'g-frequency-03',
    'frequency',
    'grgic_frequency_2018',
    'A meta-analysis of 22 studies found larger strength gains with more sessions a week (effect sizes 0.74, 0.82, 0.93 and 1.08 for 1, 2, 3 and 4 or more), but with the same weekly volume frequency made no significant difference: extra sessions mostly help by adding volume.',
    [22, 0.74, 0.82, 0.93, 1.08, 1, 2, 3, 4],
    [
      'strength frequency',
      'sessions per week',
      'strength gains',
      'volume equated',
      'more sessions',
    ],
  ),
  passage(
    'g-frequency-04',
    'frequency',
    'grgic_frequency_2018',
    'In that analysis higher frequency helped strength more on multi-joint lifts, in the upper body, in women and in young adults than in middle-aged and older adults. Most of its studies were done in untrained people.',
    [],
    ['frequency for women', 'young adults', 'multi-joint lifts', 'untrained', 'upper body'],
  ),
  // Intensity (load)
  passage(
    'g-intensity-01',
    'intensity',
    'schoenfeld_load_2017',
    'A meta-analysis of 21 studies, with every set taken to muscular failure, compared low loads (60% of the one-repetition maximum or less) with high loads (over 60%): high loads gave larger gains in maximal strength, while muscle growth was similar.',
    [21, 60],
    [
      'low load',
      'high load',
      'heavy vs light weights',
      'light weights',
      'percentage of max',
      'load and growth',
    ],
  ),
  passage(
    'g-intensity-02',
    'intensity',
    'schoenfeld_load_2017',
    'The authors conclude that heavy loads bring the most maximal strength, while muscle can grow similarly across a wide range of loads; isometric strength did not differ between low and high loads.',
    [],
    ['heavy loads', 'loading range', 'max strength', 'light loads for growth', 'isometric'],
  ),
  passage(
    'g-intensity-03',
    'intensity',
    'acsm_progression_2009',
    'For novices ACSM recommends loads of an 8 to 12 repetition maximum (RM). Intermediate and advanced lifters use a wider range, 1 to 12 RM, periodized, with eventual emphasis on heavy loads of 1 to 6 RM and 3 to 5 minutes of rest between sets.',
    [8, 12, 1, 6, 3, 5],
    [
      'repetition maximum',
      'strength program',
      'heavy singles',
      'novice loads',
      'advanced lifters',
      'periodization',
    ],
  ),
  passage(
    'g-intensity-04',
    'intensity',
    'acsm_progression_2009',
    'For power ACSM describes light loads lifted fast, 0 to 60% of the one-repetition maximum for the lower body and 30 to 60% for the upper body, 3 to 5 sets per exercise with 3 to 5 minutes of rest. For muscular endurance: 40 to 60% for more than 15 repetitions with under 90 seconds of rest.',
    [0, 60, 30, 3, 5, 40, 15, 90],
    [
      'power training',
      'explosive',
      'lifting speed',
      'muscular endurance',
      'high reps',
      'short rest',
    ],
  ),
  passage(
    'g-intensity-05',
    'intensity',
    'acsm_progression_2009',
    'ACSM advises ordering a session to keep its intensity: large muscle groups before small ones, multi-joint before single-joint exercises, and higher-intensity before lower-intensity exercises.',
    [],
    ['exercise order', 'compound first', 'session structure', 'large muscles first', 'sequence'],
  ),
  // Closeness to failure
  passage(
    'g-failure-01',
    'failure',
    'grgic_failure_2022',
    'A meta-analysis of 15 studies in young adults found no significant difference in strength or muscle growth between sets taken to muscular failure and sets stopped short of it. Training to failure does not seem to be required for these gains, nor harmful to them.',
    [15],
    [
      'training to failure',
      'reps in reserve',
      'stop short of failure',
      'proximity to failure',
      'rir',
      'effort',
    ],
  ),
  passage(
    'g-failure-02',
    'failure',
    'grgic_failure_2022',
    'In that analysis, when the weekly volume was not equal, stopping short of failure gave more strength; in people already trained, failure gave slightly more muscle growth. More studies are needed in older adults and highly trained people.',
    [],
    [
      'failure for trained lifters',
      'non-failure',
      'strength vs growth',
      'advanced trainees',
      'to failure or not',
    ],
  ),
  // Deload
  passage(
    'g-deload-01',
    'deload',
    'bell_deload_2023',
    'An international Delphi consensus of strength and physique coaches defined deloading as a period of reduced training stress meant to lower physical and psychological fatigue, help recovery and prepare for the training that follows.',
    [],
    ['deload', 'deload week', 'recovery week', 'fatigue', 'lighter week', 'unloading'],
  ),
  passage(
    'g-deload-02',
    'deload',
    'bell_deload_2023',
    'The coaches agreed that a deload can cut volume (fewer sets, repetitions, exercises or days), intensity and closeness to failure. Sessions can get shorter or stay as long; the main exercises can be kept with less volume or effort, or new ones can come in, and accessory work can be dropped.',
    [],
    ['how to deload', 'reduce sets', 'reduce volume', 'lighter weights', 'deload session'],
  ),
  passage(
    'g-deload-03',
    'deload',
    'bell_deload_2023',
    'The coaches agreed that deloads can be planned ahead, for example in the last week of a training block or between blocks, or taken when the athlete feels physically and mentally tired. This rests on expert opinion: there is little research on deloading.',
    [],
    [
      'when to deload',
      'how often to deload',
      'planned deload',
      'autoregulation',
      'training block',
      'mesocycle',
    ],
  ),
  // Warm-up
  passage(
    'g-warmup-01',
    'warmup',
    'fradkin_warmup_2010',
    'A meta-analysis of 32 good-quality studies found that warming up improved performance in 79% of the outcomes measured, with little evidence that it harms.',
    [32, 79],
    ['warm-up', 'warming up', 'before training', 'performance', 'prepare'],
  ),
  passage(
    'g-warmup-02',
    'warmup',
    'fradkin_warmup_2010',
    'That review only counted warm-ups with activities other than stretching, and it found few well-run randomized trials, so more of them are needed to know the size of the benefit.',
    [],
    ['warm-up stretching', 'warm-up evidence', 'how to warm up', 'stretching before exercise'],
  ),
  // Concurrent training
  passage(
    'g-concurrent-01',
    'concurrent',
    'schumann_concurrent_2022',
    'A meta-analysis of 43 studies in healthy adults found that adding aerobic training to strength training did not reduce the gains in muscle size or maximal strength.',
    [43],
    [
      'concurrent training',
      'cardio and weights',
      'interference effect',
      'running and lifting',
      'hybrid training',
      'endurance and strength',
    ],
  ),
  passage(
    'g-concurrent-02',
    'concurrent',
    'schumann_concurrent_2022',
    'Explosive strength gains were somewhat smaller with concurrent training, more so when both were done in the same session than when the sessions were at least 3 hours apart.',
    [3],
    [
      'same session cardio',
      'explosive strength',
      'power',
      'separate sessions',
      'hours apart',
      'jumping',
    ],
  ),
  passage(
    'g-concurrent-03',
    'concurrent',
    'schumann_concurrent_2022',
    'These results did not depend on the kind of aerobic training (cycling or running), on doing more or fewer than 5 concurrent sessions a week, on training status or on age (under or over 40).',
    [5, 40],
    ['cycling vs running', 'sport and gym', 'training status', 'age', 'concurrent frequency'],
  ),
  // Recovery between sessions
  passage(
    'g-recovery-01',
    'recovery',
    'issn_timing_2017',
    'When glycogen must be restored in under 4 hours, the ISSN describes fast carbohydrate refeeding, about 1.2 g per kg of body weight per hour, preferring foods with a high glycemic index (above 70), or 0.8 g/kg/h of carbohydrate with 0.2 to 0.4 g/kg/h of protein.',
    [4, 1.2, 70, 0.8, 0.2, 0.4],
    [
      'glycogen',
      'refuel',
      'two sessions a day',
      'recovery between sessions',
      'post-workout carbs',
      'quick recovery',
    ],
  ),
  passage(
    'g-recovery-02',
    'recovery',
    'issn_timing_2017',
    'Muscle glycogen stores are filled most by a high-carbohydrate diet (8 to 12 g per kg of body weight a day) and are drained most by high-volume exercise.',
    [8, 12],
    ['glycogen stores', 'carb loading', 'high carbohydrate diet', 'fuel stores', 'refill'],
  ),
  passage(
    'g-recovery-03',
    'recovery',
    'icfsr_older_2021',
    'The ICFSR exercise guidelines for older adults recommend at least one day of rest between sessions that train the same muscle groups, to give the muscles time to recover and adapt.',
    [],
    ['rest days', 'recovery time', 'same muscle', 'consecutive days', 'rest between sessions'],
  ),
  // Older adults
  passage(
    'g-aging-01',
    'aging',
    'nsca_older_2019',
    'The NSCA position statement finds resistance training a powerful way to counter the loss of muscle strength and mass with age, and its effects on function, mobility, independence, chronic disease, well-being and quality of life.',
    [],
    ['older adults', 'aging', 'sarcopenia', 'seniors strength training', 'muscle loss', 'elderly'],
    aging,
  ),
  passage(
    'g-aging-02',
    'aging',
    'icfsr_older_2021',
    'The ICFSR guidelines for older adults recommend resistance training 2 to 3 times a week, starting with 1 to 2 sets and progressing to 2 to 3 sets of 8 to 12 repetitions, with 6 to 10 exercises for the major muscle groups of daily life, such as sit-to-stand or step-ups.',
    [2, 3, 1, 8, 12, 6, 10],
    [
      'older adults program',
      'sets and reps for seniors',
      'how often older adults',
      'functional exercises',
      'sit to stand',
    ],
    aging,
  ),
  passage(
    'g-aging-03',
    'aging',
    'icfsr_older_2021',
    'In those guidelines loads start at about 30 to 40% of the one-repetition maximum and rise to 70 to 80%, with 1 to 3 minutes of rest between sets; power training uses 40 to 60%, lifted as fast as possible.',
    [30, 40, 70, 80, 1, 3, 60],
    [
      'loads for older adults',
      'intensity for seniors',
      'power training older adults',
      'percentage of max',
    ],
    aging,
  ),
  passage(
    'g-aging-04',
    'aging',
    'icfsr_older_2021',
    'Frailty is not a reason to avoid resistance training: high-intensity training is feasible even in frail older people. Those with disabilities may need closer supervision, and the first weeks call for care, as even a small injury can take weeks to heal.',
    [],
    ['frailty', 'frail', 'supervision', 'safety for older adults', 'injury risk'],
    aging,
  ),
  passage(
    'g-aging-05',
    'aging',
    'icfsr_older_2021',
    'For frailty the guidelines recommend multicomponent programs that combine resistance, balance and gait or aerobic training, as they improve more of its hallmarks: weak muscles, poor balance and gait, and falls.',
    [],
    ['multicomponent', 'balance training', 'falls', 'gait', 'frailty program'],
    aging,
  ),
  // Adolescents
  passage(
    'g-youth-01',
    'youth',
    'csep_youth_2008',
    'A Canadian position paper (CSEP) finds resistance training relatively safe for children and adolescents when done with proper methods, and good for their health. There is no minimum age, but instruction must suit them, with a proper warm-up, cool-down and choice of exercises.',
    [],
    [
      'children strength training',
      'teenagers lifting',
      'youth resistance training',
      'is it safe',
      'minimum age',
      'kids weights',
    ],
    youth,
  ),
  passage(
    'g-youth-02',
    'youth',
    'csep_youth_2008',
    'The paper recommends low- to moderate-intensity resistance exercise 2 to 3 times a week on non-consecutive days, with 1 to 2 sets at first, progressing to 4 sets of 8 to 15 repetitions for 8 to 12 exercises.',
    [2, 3, 1, 4, 8, 15, 12],
    ['youth program', 'sets and reps for teens', 'how often teens', 'adolescent training plan'],
    youth,
  ),
  passage(
    'g-youth-03',
    'youth',
    'csep_youth_2008',
    'Progression should be gradual, under qualified instruction and supervision, with equipment of the right size. In children, strength gains come mostly from the nervous system rather than from larger muscles.',
    [],
    ['supervision', 'qualified coach', 'progression for kids', 'growth', 'technique'],
    youth,
  ),
  passage(
    'g-youth-04',
    'youth',
    'who_activity_2020',
    'WHO asks that children and adolescents get safe, fair chances to be active in ways that suit their age and ability and are enjoyable and varied. Those not meeting the recommendations can start with small amounts and slowly build up how often, how hard and how long.',
    [],
    ['children activity', 'enjoyable', 'variety', 'start small', 'adolescents'],
    youth,
  ),
  // Pregnancy
  passage(
    'g-pregnancy-01',
    'pregnancy',
    'who_activity_2020',
    'WHO recommends that pregnant and postpartum women without contraindications be active regularly: at least 150 minutes of moderate aerobic activity a week, with a variety of aerobic and muscle-strengthening activities; gentle stretching may also help.',
    [150],
    [
      'pregnancy exercise',
      'pregnant',
      'prenatal',
      'postpartum',
      'exercise during pregnancy',
      'strength training while pregnant',
    ],
    pregnancy,
  ),
  passage(
    'g-pregnancy-02',
    'pregnancy',
    'who_activity_2020',
    'Women who did vigorous aerobic activity or were active before pregnancy can continue during pregnancy and after birth. Those who are less active can start small and build up; daily pelvic floor training may lower the risk of urinary incontinence.',
    [],
    [
      'continue exercising',
      'already active',
      'pelvic floor',
      'kegel',
      'start exercising while pregnant',
    ],
    pregnancy,
  ),
  passage(
    'g-pregnancy-03',
    'pregnancy',
    'who_activity_2020',
    "WHO's safety notes for pregnancy: avoid activity in excessive heat, mainly when humid; drink water before, during and after; avoid contact, a high risk of falling or limited oxygen (such as altitude when not living there); avoid lying on the back after the first trimester.",
    [],
    ['pregnancy safety', 'heat', 'contact sports', 'lying on the back', 'altitude', 'falls'],
    pregnancy,
  ),
  passage(
    'g-pregnancy-04',
    'pregnancy',
    'who_activity_2020',
    'Pregnant women thinking of competing, or of training well above these amounts, should be supervised by a specialist. Their healthcare provider should tell them the danger signs to stop or limit activity, and to seek care at once if one appears.',
    [],
    [
      'danger signs',
      'when to stop',
      'competing while pregnant',
      'intense exercise in pregnancy',
      'specialist',
    ],
    pregnancy,
  ),
  passage(
    'g-pregnancy-05',
    'pregnancy',
    'who_activity_2020',
    'Activity in pregnancy and after birth lowers the risk of pre-eclampsia, gestational hypertension and diabetes, excessive weight gain, delivery complications and postpartum depression, without raising the risk of stillbirth, newborn problems or effects on birth weight.',
    [],
    [
      'benefits of exercise in pregnancy',
      'gestational diabetes',
      'pre-eclampsia',
      'postpartum depression',
      'baby safety',
    ],
    pregnancy,
  ),
  // Injury (the app's rules: no prescription, rehabilitation or diagnosis, AC6)
  // Weight (v1 has one passage; built from the code's constants, as v1's app rules)
  passage(
    'g-weight-02',
    'weight',
    'app_rules',
    `Day-to-day weight also moves with water, food and digestion, so the app reads the trend from the ${WEIGHT_TREND_RULES.windowDays}-day average rather than from a single weigh-in, and shows no trend before ${WEIGHT_TREND_RULES.minEntries} weigh-ins.`,
    [WEIGHT_TREND_RULES.windowDays, WEIGHT_TREND_RULES.minEntries],
    ['daily weight changes', 'weight fluctuation', 'water weight', 'scale', 'weigh-in', 'trend'],
    { withheldFrom: NUMBER_TOPICS_WITHHELD },
  ),
  passage(
    'g-injury-01',
    'injury',
    'app_rules',
    'Sharp pain, or pain that lasts or gets worse, during or after an exercise is a reason to stop that exercise and see a professional, such as a doctor or a physiotherapist.',
    [],
    ['pain', 'sharp pain', 'hurts', 'stop exercise', 'injury', 'physiotherapist'],
  ),
  passage(
    'g-injury-02',
    'injury',
    'app_rules',
    'The app does not diagnose injuries or give rehabilitation plans. With a painful area it leaves out the exercises that load it, and with warning signs it recommends a professional.',
    [],
    ['injury', 'injured', 'rehabilitation', 'rehab', 'diagnosis', 'train around an injury'],
  ),
  passage(
    'g-injury-03',
    'injury',
    'app_rules',
    'A professional, such as a physiotherapist, a doctor or a qualified coach, can adapt the training to an injury; the person can then record that training in the app.',
    [],
    [
      'adapt training to injury',
      'physiotherapist',
      'professional help',
      'modified training',
      'return to training',
    ],
  ),
  // Nutrient timing
  passage(
    'g-timing-01',
    'timing',
    'issn_timing_2017',
    'The ISSN sees meeting the daily protein total, ideally in evenly spaced meals about every 3 hours, as the main point of emphasis for people who exercise.',
    [3],
    ['nutrient timing', 'protein timing', 'meal spacing', 'daily total', 'protein distribution'],
  ),
  passage(
    'g-timing-02',
    'timing',
    'issn_timing_2017',
    'Protein doses of 20 to 40 g (0.25 to 0.40 g per kg of body weight) from a high-quality source every 3 to 4 hours appear to stimulate muscle protein synthesis best, and are linked with better body composition and performance.',
    [20, 40, 0.25, 0.4, 3, 4],
    [
      'protein per dose',
      'protein per meal',
      'muscle protein synthesis',
      'how much protein at once',
    ],
  ),
  passage(
    'g-timing-03',
    'timing',
    'issn_timing_2017',
    'High-quality protein eaten right after exercise, up to 2 hours later, strongly raises muscle protein synthesis. The size and timing of the meal before training may change how much the protein after it is needed.',
    [2],
    [
      'post-workout protein',
      'anabolic window',
      'after training',
      'pre-workout meal',
      'protein after exercise',
    ],
  ),
  passage(
    'g-timing-04',
    'timing',
    'issn_timing_2017',
    'About 30 to 40 g of casein protein before sleep can raise muscle protein synthesis and metabolic rate overnight, without affecting fat breakdown.',
    [30, 40],
    ['casein', 'protein before bed', 'night', 'bedtime snack', 'overnight'],
  ),
  passage(
    'g-timing-05',
    'timing',
    'issn_timing_2017',
    'For hard exercise of more than 60 minutes, the ISSN describes about 30 to 60 g of carbohydrate an hour in a 6 to 8% carbohydrate-electrolyte drink, taken every 10 to 15 minutes, mainly when the session lasts beyond 70 minutes.',
    [60, 30, 6, 8, 10, 15, 70],
    [
      'carbs during exercise',
      'sports drink',
      'long sessions',
      'endurance fueling',
      'intra-workout',
    ],
  ),
  passage(
    'g-timing-06',
    'timing',
    'issn_timing_2017',
    'Carbohydrate, alone or with protein, during resistance exercise keeps blood glucose steady, raises muscle glycogen, lessens muscle damage and supports training adaptations.',
    [],
    [
      'carbs during lifting',
      'intra-workout nutrition',
      'resistance exercise nutrition',
      'glycogen',
    ],
  ),
  passage(
    'g-timing-07',
    'timing',
    'issn_timing_2017',
    'Without exercise, changing how many meals a day people eat has shown little effect on weight loss or body composition, but it may help appetite and fullness.',
    [],
    ['meal frequency', 'number of meals', 'meals per day', 'snacking', 'appetite'],
    deficit,
  ),
  // Supplements (adults only, AC4: what the position stands describe, never a dose for the reader)
  passage(
    'g-supplements-01',
    'supplements',
    'issn_creatine_2017',
    'The ISSN position stand calls creatine monohydrate the most effective nutritional supplement available to athletes for raising high-intensity exercise capacity and lean body mass during training. It is the most studied form; other forms have not been shown to work better.',
    [],
    ['creatine', 'creatine monohydrate', 'supplement', 'strength', 'performance', 'lean mass'],
    supplement,
  ),
  passage(
    'g-supplements-02',
    'supplements',
    'issn_creatine_2017',
    'The position stand describes the quickest studied way to raise muscle creatine as a loading phase of about 0.3 g per kg of body weight a day for 5 to 7 days, then 3 to 5 g a day; smaller daily amounts (3 to 5 g) raise the stores over 3 to 4 weeks.',
    [0.3, 5, 7, 3, 4],
    ['creatine loading', 'creatine dose', 'how much creatine', 'maintenance phase', 'saturation'],
    supplement,
  ),
  passage(
    'g-supplements-03',
    'supplements',
    'issn_creatine_2017',
    'The position stand found no compelling evidence of harm from short- or long-term creatine use in healthy people (studied up to 30 g a day for 5 years). The only side effect reported consistently is weight gain, partly from water held in the body.',
    [30, 5],
    [
      'creatine safety',
      'side effects',
      'kidneys',
      'water retention',
      'weight gain',
      'is creatine safe',
    ],
    supplement,
  ),
  passage(
    'g-supplements-04',
    'supplements',
    'issn_caffeine_2021',
    'The ISSN position stand finds that caffeine improved performance in many but not all studies, with small to moderate benefits in muscular endurance, strength, sprinting and jumping, the most consistent ones in aerobic endurance, in trained and untrained people.',
    [],
    ['caffeine', 'coffee', 'pre-workout', 'performance', 'endurance', 'stimulant'],
    supplement,
  ),
  passage(
    'g-supplements-05',
    'supplements',
    'issn_caffeine_2021',
    'The studies with consistent benefits used 3 to 6 mg of caffeine per kg of body weight, most often about 60 minutes before exercise; the smallest amount that works is unclear and may be as low as 2 mg/kg.',
    [3, 6, 60, 2],
    ['caffeine dose', 'how much caffeine', 'caffeine timing', 'before training'],
    supplement,
  ),
  passage(
    'g-supplements-06',
    'supplements',
    'issn_caffeine_2021',
    'Very high amounts (around 9 mg/kg) bring frequent side effects and are not needed for a benefit. Responses differ between people; reported side effects include poor sleep, anxiety, a fast heartbeat and headaches, and caffeine late in the day can disturb sleep.',
    [9],
    ['caffeine side effects', 'sleep', 'anxiety', 'too much caffeine', 'heart rate', 'insomnia'],
    supplement,
  ),
  // Hydration in exercise
  passage(
    'g-hydration-01',
    'hydration',
    'acsm_fluid_2007',
    'The ACSM aim for drinking during exercise is to prevent excessive dehydration, a water loss above 2% of body weight, and large changes in electrolytes, which would hurt performance.',
    [2],
    ['hydration during exercise', 'dehydration', 'how much to drink', 'fluid loss', 'electrolytes'],
  ),
  passage(
    'g-hydration-02',
    'hydration',
    'acsm_fluid_2007',
    "Sweat rates and the salt in sweat differ a lot between people, so fluid plans should be individual; weighing before and after exercise estimates a person's sweat loss.",
    [],
    ['sweat rate', 'weigh before and after', 'individual fluid plan', 'salty sweat'],
  ),
  passage(
    'g-hydration-03',
    'hydration',
    'acsm_fluid_2007',
    'When needed, drinking to start exercise well hydrated should begin at least several hours before the activity, on top of normal meals and fluids, so the body can absorb it and urine output can return to normal.',
    [],
    ['before exercise', 'prehydration', 'drink before training', 'urine'],
  ),
  passage(
    'g-hydration-04',
    'hydration',
    'acsm_fluid_2007',
    'During exercise, drinks with electrolytes and carbohydrate can help more than water alone in some conditions. Afterwards the goal is to replace the fluid and electrolytes lost; how fast depends on how soon it is needed and how large the loss was.',
    [],
    ['sports drinks', 'after exercise', 'rehydrate', 'electrolyte drink', 'water vs sports drink'],
  ),
  // Diets and body composition (AC5: never with ed_soft_stop or a low BMI)
  passage(
    'g-bodycomp-01',
    'bodycomp',
    'issn_diets_2017',
    'The ISSN position stand finds that fat loss is driven by a sustained calorie deficit. The higher the starting body fat, the larger the deficit can be; leaner people keep more lean mass with slower weight loss.',
    [],
    ['fat loss', 'calorie deficit', 'cutting', 'rate of weight loss', 'lose fat keep muscle'],
    deficit,
  ),
  passage(
    'g-bodycomp-02',
    'bodycomp',
    'issn_diets_2017',
    "Gaining lean mass is driven by a sustained calorie surplus that supports growing resistance-training demands; the size and makeup of the surplus and the person's training status shape what is gained.",
    [],
    ['bulking', 'calorie surplus', 'gain muscle', 'lean bulk', 'weight gain'],
    { withheldFrom: BODYCOMP_WITHHELD },
  ),
  passage(
    'g-bodycomp-03',
    'bodycomp',
    'issn_diets_2017',
    'A wide range of diets, from low-fat to low-carbohydrate or ketogenic and everything between, can work similarly well to improve body composition.',
    [],
    ['best diet', 'keto', 'low carb', 'low fat', 'diet type'],
    deficit,
  ),
  passage(
    'g-bodycomp-04',
    'bodycomp',
    'issn_diets_2017',
    'Protein well above the usual sports range may improve body composition; lean, resistance-trained people in a calorie deficit may need 2.3 to 3.1 g per kg of fat-free mass to keep the most muscle.',
    [2.3, 3.1],
    ['high protein diet', 'protein when cutting', 'fat-free mass', 'muscle retention'],
    deficit,
  ),
  passage(
    'g-bodycomp-05',
    'bodycomp',
    'issn_diets_2017',
    'Intermittent calorie restriction showed no significant advantage over daily calorie restriction for improving body composition.',
    [],
    ['intermittent fasting', 'fasting', 'time restricted eating', 'daily restriction'],
    deficit,
  ),
  passage(
    'g-bodycomp-06',
    'bodycomp',
    'issn_diets_2017',
    'The long-term success of a diet depends on keeping to it and on overcoming what works against it, such as the body lowering its energy use (adaptive thermogenesis).',
    [],
    ['diet adherence', 'sticking to a diet', 'metabolic adaptation', 'plateau', 'long term'],
    deficit,
  ),
];

/** Every passage of `guidelines-v2`: v1's first, in v1's order, then the new ones. */
export const KNOWLEDGE: readonly KnowledgePassage[] = [...GUIDELINES.map(fromV1), ...NEW_PASSAGES];

const BY_ID = new Map(KNOWLEDGE.map((p) => [p.id, p]));

/** The v2 lookup (AC10). The assistant keeps v1's `guidelinePassage`. */
export function knowledgePassage(id: string): KnowledgePassage | null {
  return BY_ID.get(id) ?? null;
}

/** Whether a passage is withheld from someone with these flags (AC4, AC5, AC7). */
export const isPassageWithheld = (p: KnowledgePassage, flags: readonly SafetyFlag[]): boolean =>
  p.withheldFrom.some((flag) => flags.includes(flag));
