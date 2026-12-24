import type { KnowledgeTopic, SafetyFlag } from '@pt/contracts';

/**
 * The search eval of `guidelines-v2` (spec 029 AC8): English queries as a training or nutrition program
 * would ask them, each with the passage expected first (`null`: nothing should come back for these
 * flags). Written on 2026-12-17 by an agent that read only the passages' ids, topics, flags and texts,
 * without their keywords or the search code, so the cases do not echo the index.
 */
export interface GuidelineSearchCase {
  query: string;
  topic?: KnowledgeTopic;
  expected: string | null;
  flags?: SafetyFlag[];
  note?: string;
}

export const GUIDELINE_SEARCH_CASES: readonly GuidelineSearchCase[] = [
  {
    query: 'how many weekly sets per muscle group for hypertrophy',
    topic: 'volume',
    expected: 'g-volume-03',
  },
  { query: 'does doing more sets lead to more muscle growth', expected: 'g-volume-01' },
  { query: 'more total sets per week, more size? what the research says', expected: 'g-volume-01' },
  { query: 'how much extra muscle growth per additional weekly set', expected: 'g-volume-02' },
  {
    query: 'hypertrophy block: sets per exercise and which rep-max range to use most',
    expected: 'g-volume-04',
    note: 'resistance-02 gives hypertrophy loads for novices; volume-04 is the multi-set, periodized RM-zone guidance',
  },
  { query: 'is 10+ sets per muscle a week clearly better than 5 to 9', expected: 'g-volume-03' },
  {
    query: 'train each muscle once or twice a week for hypertrophy',
    topic: 'frequency',
    expected: 'g-frequency-01',
  },
  {
    query: 'bro split vs upper lower: how often to hit a muscle for size',
    expected: 'g-frequency-01',
  },
  {
    query: 'is hitting each muscle 3x per week better than 2x for growth',
    expected: 'g-frequency-02',
  },
  {
    query: 'does training frequency matter for strength when weekly volume is equated',
    topic: 'frequency',
    expected: 'g-frequency-03',
  },
  { query: 'do more gym sessions per week give bigger strength gains', expected: 'g-frequency-03' },
  {
    query:
      'does higher frequency help strength in middle-aged and older lifters as much as in young ones',
    expected: 'g-frequency-04',
  },
  {
    query: 'light loads under 60% 1RM vs heavy loads, sets to failure: strength and size',
    topic: 'intensity',
    expected: 'g-intensity-01',
    note: 'intensity-02 states the same conclusion; 01 holds the comparison itself',
  },
  { query: 'does load matter for isometric strength gains', expected: 'g-intensity-02' },
  {
    query: 'periodizing loads for advanced lifters with a heavy low-rep emphasis',
    expected: 'g-intensity-03',
  },
  {
    query: 'load and rest for power training like jump squats or speed bench',
    expected: 'g-intensity-04',
  },
  { query: 'muscular endurance training: load, reps and rest', expected: 'g-intensity-04' },
  {
    query: 'exercise order in a session: compound lifts before isolation',
    topic: 'intensity',
    expected: 'g-intensity-05',
  },
  { query: 'should squats come before leg extensions in the workout', expected: 'g-intensity-05' },
  {
    query: 'is training to failure necessary for hypertrophy',
    topic: 'failure',
    expected: 'g-failure-01',
  },
  { query: 'should every set be taken to failure for strength', expected: 'g-failure-01' },
  {
    query: 'failure vs 2 RIR in already trained lifters: muscle growth',
    topic: 'failure',
    expected: 'g-failure-02',
  },
  {
    query: "leaving reps in reserve when weekly volume isn't matched: strength results",
    expected: 'g-failure-02',
  },
  { query: 'what is a deload and what is it for', topic: 'deload', expected: 'g-deload-01' },
  { query: 'deload week: cut sets, weight or proximity to failure?', expected: 'g-deload-02' },
  { query: 'during a deload should I drop accessory exercises', expected: 'g-deload-02' },
  {
    query: 'how often to schedule a deload in a program',
    topic: 'deload',
    expected: 'g-deload-03',
  },
  {
    query: 'deload when feeling burnt out vs planned at the end of a block',
    expected: 'g-deload-03',
  },
  { query: 'does warming up improve performance', topic: 'warmup', expected: 'g-warmup-01' },
  { query: 'can warming up before lifting hurt performance', expected: 'g-warmup-01' },
  { query: 'how strong is the evidence for warm-ups, randomized trials', expected: 'g-warmup-02' },
  {
    query: 'static stretching as a warm-up before training',
    expected: 'g-warmup-02',
    note: 'only passage that mentions stretching in a warm-up (it was left out of the review)',
  },
  { query: 'does cardio kill muscle gains', expected: 'g-concurrent-01' },
  {
    query: 'interference effect: adding running to lifting, effect on strength and size',
    topic: 'concurrent',
    expected: 'g-concurrent-01',
  },
  {
    query: 'cardio and weights in the same session or separate, how many hours apart',
    topic: 'concurrent',
    expected: 'g-concurrent-02',
  },
  {
    query: 'does concurrent training blunt explosive power like jumping',
    expected: 'g-concurrent-02',
  },
  {
    query: 'is cycling or running better as cardio alongside lifting',
    expected: 'g-concurrent-03',
  },
  { query: 'does the cardio interference effect differ over age 40', expected: 'g-concurrent-03' },
  {
    query: 'two sessions in one day: how to refill glycogen fast',
    topic: 'recovery',
    expected: 'g-recovery-01',
  },
  {
    query: 'high glycemic carbs with protein per hour for quick recovery',
    expected: 'g-recovery-01',
  },
  { query: 'what drains muscle glycogen most and what diet refills it', expected: 'g-recovery-02' },
  {
    query: 'rest days before training the same muscles again for seniors',
    expected: 'g-recovery-03',
    note: 'aging passages cover the program; recovery-03 is the rest-day rule',
  },
  {
    query: 'benefits of resistance training for older adults and sarcopenia',
    topic: 'aging',
    expected: 'g-aging-01',
  },
  {
    query: 'strength program for a 70 year old: sets, reps, days per week',
    expected: 'g-aging-02',
  },
  {
    query: 'functional exercises like getting up from a chair for elderly lifters',
    expected: 'g-aging-02',
  },
  {
    query: 'starting load as % of 1RM for an older beginner and how to progress',
    expected: 'g-aging-03',
  },
  {
    query: 'is heavy lifting safe for frail elderly people',
    topic: 'aging',
    expected: 'g-aging-04',
  },
  { query: 'exercise for frailty: combine strength, balance and walking', expected: 'g-aging-05' },
  { query: 'is weightlifting safe for kids and teens', topic: 'youth', expected: 'g-youth-01' },
  { query: 'minimum age to start strength training', expected: 'g-youth-01' },
  {
    query: 'resistance training for adolescents: sets, reps and days per week',
    topic: 'youth',
    expected: 'g-youth-02',
  },
  {
    query: 'do children get stronger by building muscle or through the nervous system',
    expected: 'g-youth-03',
  },
  { query: 'how should an inactive child start exercising', expected: 'g-youth-04' },
  {
    query: 'lifting plan for a 15 year old: how many sets and reps',
    expected: 'g-youth-02',
    flags: ['teen_limited'],
  },
  {
    query: 'does a teenager need supervision and kid-sized equipment to lift',
    expected: 'g-youth-03',
    flags: ['teen_limited'],
  },
  {
    query: 'how much exercise is recommended during pregnancy',
    topic: 'pregnancy',
    expected: 'g-pregnancy-01',
  },
  {
    query: 'can I keep running while pregnant if I already ran before',
    expected: 'g-pregnancy-02',
  },
  { query: 'pelvic floor exercises in pregnancy and incontinence', expected: 'g-pregnancy-02' },
  { query: 'activities and positions to avoid while pregnant', expected: 'g-pregnancy-03' },
  {
    query: 'warning signs to stop exercising when pregnant',
    topic: 'pregnancy',
    expected: 'g-pregnancy-04',
  },
  {
    query: 'benefits of exercise in pregnancy: preeclampsia and gestational diabetes',
    expected: 'g-pregnancy-05',
  },
  {
    query: 'should I do strength training while pregnant',
    expected: 'g-pregnancy-01',
    flags: ['pregnancy'],
    note: '02 and 03 are also relevant; 01 is the recommendation that includes muscle strengthening',
  },
  {
    query: 'training in hot humid weather while pregnant',
    expected: 'g-pregnancy-03',
    flags: ['pregnancy'],
  },
  {
    query: 'can I still compete in powerlifting while pregnant',
    expected: 'g-pregnancy-04',
    flags: ['pregnancy'],
  },
  {
    query: 'knee pain during squats, should I keep going',
    topic: 'injury',
    expected: 'g-injury-01',
  },
  { query: 'sharp shoulder pain when benching', expected: 'g-injury-01' },
  {
    query: 'can you write a rehab program for my lower back',
    topic: 'injury',
    expected: 'g-injury-02',
  },
  {
    query: 'plan my training around a sprained ankle',
    expected: 'g-injury-02',
    note: 'injury-03 is close; 02 states what the app does with a painful area (spec 030)',
  },
  { query: 'my physio gave me exercises, can I log them in the app', expected: 'g-injury-03' },
  {
    query: 'does protein timing matter or only the daily total',
    topic: 'timing',
    expected: 'g-timing-01',
  },
  {
    query: 'protein per meal to maximize muscle protein synthesis',
    expected: 'g-timing-02',
    note: 'protein-02 is a near-duplicate; timing-02 is the one framed around muscle protein synthesis',
  },
  { query: 'anabolic window: protein right after a workout', expected: 'g-timing-03' },
  {
    query: 'does the post-workout meal matter if I ate shortly before training',
    expected: 'g-timing-03',
  },
  { query: 'casein shake before bed', topic: 'timing', expected: 'g-timing-04' },
  {
    query: 'how concentrated should a sports drink be and how often to sip in a long hard session',
    expected: 'g-timing-05',
    note: 'carbs-02 gives grams per hour; timing-05 adds the drink concentration and sipping interval',
  },
  { query: 'intra-workout carbs during weight training', expected: 'g-timing-06' },
  { query: 'does eating more meals a day help fat loss', expected: 'g-timing-07' },
  {
    query: 'how many meals a day to lose weight faster',
    expected: null,
    flags: ['ed_soft_stop'],
    note: 'timing-07 and the bodycomp passages are withheld',
  },
  {
    query: 'is creatine worth taking for strength and lean mass',
    topic: 'supplements',
    expected: 'g-supplements-01',
  },
  { query: 'creatine HCl vs monohydrate', expected: 'g-supplements-01' },
  { query: 'creatine loading phase dose', topic: 'supplements', expected: 'g-supplements-02' },
  {
    query: 'skip loading and just take 5 g creatine daily: how long to saturate',
    expected: 'g-supplements-02',
  },
  { query: 'is creatine safe long term', expected: 'g-supplements-03' },
  { query: 'creatine water retention and weight gain', expected: 'g-supplements-03' },
  {
    query: 'does caffeine improve workout performance',
    topic: 'supplements',
    expected: 'g-supplements-04',
  },
  {
    query: 'pre-workout caffeine dose mg per kg and when to take it',
    expected: 'g-supplements-05',
  },
  { query: 'caffeine side effects, jitters and sleep', expected: 'g-supplements-06' },
  { query: 'should a 16 year old take creatine', expected: null, flags: ['teen_limited'] },
  { query: 'how much caffeine is ok before a workout', expected: null, flags: ['pregnancy'] },
  { query: 'is creatine safe with kidney disease', expected: null, flags: ['medical_condition'] },
  {
    query: 'caffeine dose for endurance performance',
    expected: null,
    flags: ['medical_condition'],
  },
  {
    query: 'ACSM goal for drinking during exercise: limit fluid loss and electrolyte shifts',
    topic: 'hydration',
    expected: 'g-hydration-01',
    note: 'water-03 has the same 2% figure; hydration-01 is the performance and electrolyte aim',
  },
  { query: 'how to estimate my sweat rate', expected: 'g-hydration-02' },
  { query: 'heavy salty sweater, should my fluid plan be individual', expected: 'g-hydration-02' },
  {
    query: 'pre-hydrating before a race: how far ahead',
    topic: 'hydration',
    expected: 'g-hydration-03',
  },
  { query: 'electrolyte drink vs plain water during exercise', expected: 'g-hydration-04' },
  {
    query: 'replacing electrolytes after a sweaty session',
    expected: 'g-hydration-04',
    note: 'water-03 covers fluid per kg lost; hydration-04 covers electrolytes and how fast',
  },
  {
    query: 'should leaner people use a smaller calorie deficit',
    topic: 'bodycomp',
    expected: 'g-bodycomp-01',
  },
  { query: 'what actually drives fat loss', expected: 'g-bodycomp-01' },
  {
    query: 'do I need a calorie surplus to build muscle on a lean bulk',
    topic: 'bodycomp',
    expected: 'g-bodycomp-02',
  },
  { query: 'keto vs low fat diet for body recomposition', expected: 'g-bodycomp-03' },
  {
    query: 'protein grams per kg of lean mass on a cut',
    expected: 'g-bodycomp-04',
    note: 'protein-03 is close but has no numbers',
  },
  {
    query: 'intermittent fasting vs daily calorie restriction',
    topic: 'bodycomp',
    expected: 'g-bodycomp-05',
  },
  { query: 'metabolic adaptation and sticking to a diet long term', expected: 'g-bodycomp-06' },
  { query: 'how big should my calorie deficit be', expected: null, flags: ['ed_soft_stop'] },
  { query: 'intermittent fasting to drop fat faster', expected: null, flags: ['ed_soft_stop'] },
  { query: 'keto or low carb for fat loss', expected: null, flags: ['low_target_bmi'] },
  {
    query: 'why does my weight change so much from one day to the next',
    topic: 'weight',
    expected: 'g-weight-02',
  },
  {
    query: "why doesn't the app show my weight trend yet",
    expected: 'g-weight-02',
    note: 'weight-01 also mentions 3 weigh-ins; weight-02 states there is no trend before them',
  },
  {
    query: 'scale jumped a kilo overnight, is it fat',
    expected: 'g-weight-02',
    flags: ['low_bmi'],
  },
  {
    query: 'scale went up overnight, did I gain fat',
    expected: null,
    flags: ['ed_soft_stop'],
    note: 'both weight passages are withheld from ed_soft_stop',
  },
  { query: 'Mifflin-St Jeor BMR formula', topic: 'energy', expected: 'g-energy-01' },
  { query: 'activity multiplier ranges from sedentary to very active', expected: 'g-energy-02' },
  { query: "how do I know I'm eating at maintenance", expected: 'g-energy-03' },
  { query: 'what does a MET value mean', expected: 'g-training-01' },
  {
    query: 'MET value of weight training and bodybuilding',
    topic: 'training',
    expected: 'g-training-02',
  },
  {
    query: 'how much protein per kg do active people need',
    topic: 'protein',
    expected: 'g-protein-01',
    note: 'protein-04 and targets-07 are close; protein-01 is the general daily range',
  },
  { query: 'can I hit my protein with whole foods, no shakes', expected: 'g-protein-02' },
  {
    query: 'higher protein with lifting to keep lean mass while losing weight',
    expected: 'g-protein-03',
    note: 'bodycomp-04 is a near-duplicate with numbers per kg of fat-free mass',
  },
  { query: 'at what intake does extra protein stop adding muscle', expected: 'g-protein-04' },
  { query: 'does protein supplementation help older lifters less', expected: 'g-protein-05' },
  { query: 'is a high protein diet harmful, is there an upper limit', expected: 'g-protein-06' },
  {
    query: 'carbs per kg for endurance training 2 hours a day',
    topic: 'carbs',
    expected: 'g-carbs-01',
  },
  {
    query: 'carbs per hour during a 3 hour bike ride',
    expected: 'g-carbs-02',
    note: 'timing-05 covers sessions over 60 minutes; only carbs-02 covers beyond 2.5 hours',
  },
  { query: 'carb cycling: more carbs on hard training days', expected: 'g-carbs-03' },
  { query: 'what share of calories should come from carbohydrates', expected: 'g-carbs-04' },
  { query: 'how much fibre a day', topic: 'fiber', expected: 'g-fiber-01' },
  { query: 'best high-fiber foods', expected: 'g-fiber-02' },
  { query: 'what percent of calories should come from fat', expected: 'g-fat-01' },
  { query: 'omega-3 EPA and DHA daily amount', expected: 'g-fat-02' },
  { query: 'is a very low fat diet bad for athletes', expected: 'g-fat-03' },
  { query: 'how much water should I drink a day', topic: 'water', expected: 'g-water-01' },
  { query: 'do I need more water in hot weather', expected: 'g-water-02' },
  { query: 'how much to drink after exercise per kg of weight lost', expected: 'g-water-03' },
  { query: 'WHO weekly cardio minutes for adults', topic: 'activity', expected: 'g-activity-01' },
  {
    query: 'WHO recommendation on muscle-strengthening days for health',
    expected: 'g-activity-02',
  },
  { query: 'how many days a week should people over 65 train balance', expected: 'g-activity-04' },
  {
    query: 'extra health benefit from more than 5 hours of moderate exercise a week',
    expected: 'g-activity-03',
  },
  { query: 'how much daily activity does a 10 year old need', expected: 'g-activity-05' },
  {
    query: 'rest between sets: heavy compound vs isolation exercises',
    topic: 'resistance',
    expected: 'g-resistance-01',
  },
  {
    query: 'beginner hypertrophy load as % of 1RM and reps',
    topic: 'resistance',
    expected: 'g-resistance-02',
    note: 'intensity-03 gives novice loads in RM; resistance-02 in % of 1RM for hypertrophy',
  },
  { query: 'novice strength training intensity in % of 1RM', expected: 'g-resistance-03' },
  { query: 'how many days a week should a beginner lift', expected: 'g-resistance-04' },
  { query: 'progressive overload: when to add weight to the bar', expected: 'g-resistance-05' },
  { query: 'how many hours of sleep do adults need', topic: 'sleep', expected: 'g-sleep-01' },
  { query: 'effects of sleeping under 7 hours on performance and weight', expected: 'g-sleep-02' },
  { query: 'is sleeping more than 9 hours too much', expected: 'g-sleep-03' },
  { query: 'BMI cutoff for malnutrition', expected: 'g-lowbmi-01' },
  { query: 'unintentional weight loss percentage that needs a doctor', expected: 'g-lowbmi-02' },
  {
    query: 'how does the app estimate my daily calories',
    topic: 'targets',
    expected: 'g-targets-01',
  },
  {
    query: 'how the app turns my planned workouts into an activity factor',
    expected: 'g-targets-02',
  },
  { query: "how big is the app's calorie deficit when losing weight", expected: 'g-targets-03' },
  { query: 'lowest calorie target the app will set', expected: 'g-targets-05' },
  { query: "why won't the app give me a calorie deficit", expected: 'g-targets-06' },
  { query: 'how the app sets my protein target', topic: 'targets', expected: 'g-targets-07' },
  { query: 'how the app splits fat, carbs and fibre', expected: 'g-targets-08' },
  { query: 'carb minimum in the app for sport performance training', expected: 'g-targets-09' },
  {
    query: 'when does the weekly review start and what data does it need',
    topic: 'review',
    expected: 'g-review-01',
  },
  {
    query: 'what weekly weight change the review calls too fast or too slow',
    expected: 'g-review-02',
  },
  { query: 'how much can the weekly review change my calories', expected: 'g-review-03' },
  { query: 'why is my readiness low today', topic: 'readiness', expected: 'g-readiness-01' },
  { query: 'what changes in my workout on a reduced readiness day', expected: 'g-readiness-02' },
  {
    query: "how the weight trend compares this week's average with the previous one",
    expected: 'g-weight-01',
  },
  {
    query: 'how much protein per day to build muscle',
    expected: 'g-protein-01',
    flags: ['ed_soft_stop'],
  },
  {
    query: 'how many hours of sleep for good recovery',
    expected: 'g-sleep-01',
    flags: ['ed_soft_stop'],
  },
  {
    query: 'how many calories should I eat a day',
    expected: null,
    flags: ['ed_soft_stop'],
    note: 'every energy and targets passage is withheld from ed_soft_stop',
  },
  { query: "the app won't let me cut, why", expected: 'g-targets-06', flags: ['low_bmi'] },
  {
    query: 'calorie surplus to gain weight',
    expected: 'g-targets-04',
    flags: ['low_bmi'],
    note: 'bodycomp-02 is withheld from low_bmi',
  },
  {
    query: 'how many extra calories should a teenager eat to bulk',
    expected: 'g-targets-04',
    flags: ['teen_limited'],
    note: 'targets-04 states the under-18 cap',
  },
  {
    query: 'can I go on a calorie deficit at 16',
    expected: 'g-targets-06',
    flags: ['teen_limited'],
    note: 'targets-03 is withheld; targets-06 says no deficit under 18',
  },
  {
    query: 'calorie deficit to lose weight while pregnant',
    expected: 'g-targets-06',
    flags: ['pregnancy'],
    note: 'targets-06 says no targets in pregnancy and refers to the midwife or doctor',
  },
  {
    query: 'how much protein to keep muscle in a deficit',
    expected: 'g-protein-01',
    flags: ['ed_soft_stop', 'low_bmi'],
    note: 'protein-03 and bodycomp-04 are withheld; protein-01 covers keeping muscle',
  },
];
