import { REVIEW_RULES, type GuidelineSourceId } from '@pt/contracts';
import { READINESS_RULES } from '../checkin/readiness';
import {
  ACTIVITY_FACTOR_CEILING,
  ACTIVITY_MET,
  HIGH_TRAINING_LOAD_MINUTES,
  HOURS_PER_WEEK,
  JOB_FACTORS,
} from '../nutrition/activity';
import {
  PROTEIN_G_PER_KG,
  REFERENCE_BMI,
  REFERENCE_BMI_THRESHOLD,
  SPORT_CARBS_BANDS,
} from '../nutrition/focus';
import { CALORIE_FLOOR, ENERGY_RULES } from '../nutrition/targets';
import { SAFETY_RULES } from '../safety/profile';
import { roundTo } from '../units';
import { WEIGHT_TREND_RULES } from '../weight/trend';

/**
 * `guidelines-v1` (spec 015 AC19): the first slice of the guidelines the questions assistant answers
 * from, placed in its cached system prompt. Each passage is a short English summary written by us (no
 * text copied from the source), with the numbers it states listed apart, so a test can check them and
 * `validateAssistantAnswer` can accept an answer's numbers only from the passages it cites. The `app_rules`
 * passages are built from the code's own constants, so they never drift from what the app computes.
 * Every passage is PROVISIONAL until the professional review (spec 015 Open questions).
 */
export const GUIDELINES_VERSION = 'guidelines-v1';

export interface GuidelineSource {
  /** Authors or body, as cited. */
  authors: string;
  title: string;
  /** Journal or publisher. */
  publication: string;
  year: number;
  /** A DOI link or the publisher's page; null for the app's own rules ("¿Cómo se calcula?"). */
  url: string | null;
  /** Why the summary may be used, in English (the eval's reports). */
  license: string;
  /** The same note for "Fuentes de datos", worded in i18n (`guidelines.licenses`). */
  licenseKind: GuidelineLicenseKind;
}

export type GuidelineLicenseKind =
  'own_words' | 'open_access_cc_by_4' | 'cc_by_nc_sa_3_igo' | 'app_rules';

const OWN_WORDS = 'Summarized in our own words; no text, table or figure reproduced.';

/** The sources of `guidelines-v1` ("Sources" of spec 015). Their es/en names live in i18n. */
export const GUIDELINE_SOURCES: Readonly<Record<GuidelineSourceId, GuidelineSource>> = {
  mifflin_1990: {
    authors: 'Mifflin M.D., St Jeor S.T., Hill L.A., Scott B.J., Daugherty S.A., Koh Y.O.',
    title: 'A new predictive equation for resting energy expenditure in healthy individuals',
    publication: 'The American Journal of Clinical Nutrition',
    year: 1990,
    url: 'https://doi.org/10.1093/ajcn/51.2.241',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  fao_who_unu_2004: {
    authors: 'FAO/WHO/UNU Expert Consultation',
    title: 'Human energy requirements',
    publication: 'FAO Food and Nutrition Technical Report Series 1',
    year: 2004,
    url: 'https://www.fao.org/4/y5686e/y5686e00.htm',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  ainsworth_2011: {
    authors: 'Ainsworth B.E. et al.',
    title: '2011 Compendium of Physical Activities: a second update of codes and MET values',
    publication: 'Medicine & Science in Sports & Exercise',
    year: 2011,
    url: 'https://doi.org/10.1249/MSS.0b013e31821ece12',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  issn_protein_2017: {
    authors: 'Jäger R. et al.',
    title: 'International Society of Sports Nutrition position stand: protein and exercise',
    publication: 'Journal of the International Society of Sports Nutrition',
    year: 2017,
    url: 'https://doi.org/10.1186/s12970-017-0177-8',
    license: `Open access (CC BY 4.0). ${OWN_WORDS}`,
    licenseKind: 'open_access_cc_by_4',
  },
  morton_2018: {
    authors: 'Morton R.W. et al.',
    title:
      'A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults',
    publication: 'British Journal of Sports Medicine',
    year: 2018,
    url: 'https://doi.org/10.1136/bjsports-2017-097608',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  efsa_protein_2012: {
    authors: 'EFSA Panel on Dietetic Products, Nutrition and Allergies (NDA)',
    title: 'Scientific Opinion on Dietary Reference Values for protein',
    publication: 'EFSA Journal',
    year: 2012,
    url: 'https://doi.org/10.2903/j.efsa.2012.2557',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  acsm_and_dc_2016: {
    authors: 'Thomas D.T., Erdman K.A., Burke L.M.',
    title:
      'Position of the Academy of Nutrition and Dietetics, Dietitians of Canada, and the American College of Sports Medicine: nutrition and athletic performance',
    publication: 'Journal of the Academy of Nutrition and Dietetics',
    year: 2016,
    url: 'https://doi.org/10.1016/j.jand.2015.12.006',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  burke_2011: {
    authors: 'Burke L.M., Hawley J.A., Wong S.H., Jeukendrup A.E.',
    title: 'Carbohydrates for training and competition',
    publication: 'Journal of Sports Sciences',
    year: 2011,
    url: 'https://doi.org/10.1080/02640414.2011.585473',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  efsa_carbs_fibre_2010: {
    authors: 'EFSA Panel on Dietetic Products, Nutrition and Allergies (NDA)',
    title: 'Scientific Opinion on Dietary Reference Values for carbohydrates and dietary fibre',
    publication: 'EFSA Journal',
    year: 2010,
    url: 'https://doi.org/10.2903/j.efsa.2010.1462',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  efsa_fats_2010: {
    authors: 'EFSA Panel on Dietetic Products, Nutrition and Allergies (NDA)',
    title: 'Scientific Opinion on Dietary Reference Values for fats',
    publication: 'EFSA Journal',
    year: 2010,
    url: 'https://doi.org/10.2903/j.efsa.2010.1461',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  efsa_water_2010: {
    authors: 'EFSA Panel on Dietetic Products, Nutrition and Allergies (NDA)',
    title: 'Scientific Opinion on Dietary reference values for water',
    publication: 'EFSA Journal',
    year: 2010,
    url: 'https://doi.org/10.2903/j.efsa.2010.1459',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  who_activity_2020: {
    authors: 'World Health Organization',
    title: 'WHO guidelines on physical activity and sedentary behaviour',
    publication: 'World Health Organization',
    year: 2020,
    url: 'https://www.who.int/publications/i/item/9789240015128',
    license: `CC BY-NC-SA 3.0 IGO. ${OWN_WORDS}`,
    licenseKind: 'cc_by_nc_sa_3_igo',
  },
  acsm_progression_2009: {
    authors: 'American College of Sports Medicine',
    title: 'Position stand: progression models in resistance training for healthy adults',
    publication: 'Medicine & Science in Sports & Exercise',
    year: 2009,
    url: 'https://doi.org/10.1249/MSS.0b013e3181915670',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  aasm_srs_sleep_2015: {
    authors: 'Watson N.F. et al.',
    title:
      'Recommended amount of sleep for a healthy adult: a joint consensus statement of the American Academy of Sleep Medicine and Sleep Research Society',
    publication: 'Journal of Clinical Sleep Medicine',
    year: 2015,
    url: 'https://doi.org/10.5664/jcsm.4758',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  glim_2019: {
    authors: 'Cederholm T., Jensen G.L. et al.',
    title: 'GLIM criteria for the diagnosis of malnutrition',
    publication: 'Clinical Nutrition',
    year: 2019,
    url: 'https://doi.org/10.1016/j.clnu.2018.08.002',
    license: OWN_WORDS,
    licenseKind: 'own_words',
  },
  app_rules: {
    authors: 'Personal Trainer',
    title: 'App rules (provisional)',
    publication: 'This app ("¿Cómo se calcula?")',
    year: 2026,
    url: null,
    license: 'Our own rules, provisional until the professional review.',
    licenseKind: 'app_rules',
  },
};

export const GUIDELINE_TOPICS = [
  'energy',
  'training',
  'protein',
  'carbs',
  'fiber',
  'fat',
  'water',
  'activity',
  'resistance',
  'sleep',
  'lowbmi',
  'targets',
  'review',
  'readiness',
  'weight',
] as const;
export type GuidelineTopic = (typeof GUIDELINE_TOPICS)[number];

export interface GuidelinePassage {
  /** `g-<topic>-<two digits>`. */
  id: string;
  topic: GuidelineTopic;
  sourceId: GuidelineSourceId;
  /** An English summary in our words. */
  text: string;
  /** Every number the text states (a test checks they are the same). */
  numbers: readonly number[];
}

const passage = (
  id: string,
  topic: GuidelineTopic,
  sourceId: GuidelineSourceId,
  text: string,
  numbers: readonly number[] = [],
): GuidelinePassage => ({ id, topic, sourceId, text, numbers });

// ── Summaries of published guidelines ──────────────────────────────────────────────────────────────

const PUBLISHED: readonly GuidelinePassage[] = [
  passage(
    'g-energy-01',
    'energy',
    'mifflin_1990',
    'Resting energy is estimated with the Mifflin-St Jeor equation: 10 × weight in kg + 6.25 × height in cm − 5 × age in years, plus 5 for men or minus 161 for women. It is an estimate for groups; a person can need more or less.',
    [10, 6.25, 5, 161],
  ),
  passage(
    'g-energy-02',
    'energy',
    'fao_who_unu_2004',
    'Daily energy needs are resting energy times a physical activity level (PAL). The FAO/WHO/UNU report groups lifestyles as sedentary or light (PAL 1.40 to 1.69), active (1.70 to 1.99) and vigorous (2.00 to 2.40); a level above 2.40 is hard to keep up for long.',
    [1.4, 1.69, 1.7, 1.99, 2, 2.4],
  ),
  passage(
    'g-energy-03',
    'energy',
    'fao_who_unu_2004',
    "The report defines a person's energy requirement as the food energy that balances what they spend while keeping body size and composition stable, with the physical activity that long-term health needs. Weight kept stable over weeks is the practical sign of that balance.",
  ),
  passage(
    'g-training-01',
    'training',
    'ainsworth_2011',
    'The Compendium of Physical Activities gives each activity a MET value: its energy cost as a multiple of resting, where 1 MET is sitting quietly. Light activities are under 3 METs, moderate ones 3 to 5.9 and vigorous ones 6 or more.',
    [1, 3, 5.9, 6],
  ),
  passage(
    'g-training-02',
    'training',
    'ainsworth_2011',
    'In the Compendium, resistance training with several exercises of 8 to 15 repetitions is about 3.5 METs, and vigorous power lifting or body building about 6 METs.',
    [8, 15, 3.5, 6],
  ),
  passage(
    'g-protein-01',
    'protein',
    'issn_protein_2017',
    'For most people who exercise, 1.4 to 2.0 g of protein per kg of body weight a day is enough to build and keep muscle.',
    [1.4, 2],
  ),
  passage(
    'g-protein-02',
    'protein',
    'issn_protein_2017',
    'Spreading protein over the day helps: about 0.25 g per kg of body weight per meal, or 20 to 40 g, every 3 to 4 hours. Whole foods can cover these needs; supplements are a practical option, not a requirement.',
    [0.25, 20, 40, 3, 4],
  ),
  passage(
    'g-protein-03',
    'protein',
    'issn_protein_2017',
    'For lean, resistance-trained people losing weight, a protein intake above the usual range helps keep lean mass, together with resistance training.',
  ),
  passage(
    'g-protein-04',
    'protein',
    'morton_2018',
    'A meta-analysis of resistance-training studies found that extra protein added a little to the gains in muscle mass and strength; for muscle mass, the benefit levelled off at about 1.6 g per kg of body weight a day, possibly up to about 2.2 g/kg.',
    [1.6, 2.2],
  ),
  passage(
    'g-protein-05',
    'protein',
    'morton_2018',
    'In that analysis the training itself drove most of the gains; extra protein helped less with age and more in people already used to resistance training.',
  ),
  passage(
    'g-protein-06',
    'protein',
    'efsa_protein_2012',
    'For healthy adults the European population reference intake for protein is 0.83 g per kg of body weight a day. EFSA found intakes up to about twice that amount usual and safe in Europe, and set no upper limit.',
    [0.83],
  ),
  passage(
    'g-carbs-01',
    'carbs',
    'acsm_and_dc_2016',
    'Daily carbohydrate for training depends on the load: 3 to 5 g per kg of body weight for light or skill-based training, 5 to 7 g/kg for moderate exercise of about 1 hour a day, 6 to 10 g/kg for endurance training of 1 to 3 hours a day, and 8 to 12 g/kg for 4 to 5 hours a day or more.',
    [3, 5, 7, 1, 6, 10, 8, 12, 4],
  ),
  passage(
    'g-carbs-02',
    'carbs',
    'burke_2011',
    'For exercise lasting 1 to 2.5 hours, 30 to 60 g of carbohydrate per hour during the session can help performance; beyond 2.5 hours, up to 90 g per hour from mixed sugars. Short sessions do not need it.',
    [1, 2.5, 30, 60, 90],
  ),
  passage(
    'g-carbs-03',
    'carbs',
    'burke_2011',
    "For athletes training for performance, carbohydrate can be matched to each day's training: more on long or hard days, less on light days. The app keeps one daily target.",
  ),
  passage(
    'g-carbs-04',
    'carbs',
    'efsa_carbs_fibre_2010',
    'For adults, carbohydrates should give 45 to 60% of daily energy.',
    [45, 60],
  ),
  passage(
    'g-fiber-01',
    'fiber',
    'efsa_carbs_fibre_2010',
    'An intake of 25 g of dietary fibre a day is adequate for normal bowel function in adults. Diets rich in fibre-containing foods, above 25 g a day, are linked with a lower risk of heart disease and type 2 diabetes and with better weight maintenance.',
    [25, 2],
  ),
  passage(
    'g-fiber-02',
    'fiber',
    'efsa_carbs_fibre_2010',
    'Whole-grain cereals, pulses, vegetables, fruit and nuts are the main sources of dietary fibre.',
  ),
  passage(
    'g-fat-01',
    'fat',
    'efsa_fats_2010',
    'For adults, total fat should give 20 to 35% of daily energy.',
    [20, 35],
  ),
  passage(
    'g-fat-02',
    'fat',
    'efsa_fats_2010',
    'Saturated and trans fats should be as low as a nutritionally adequate diet allows; for the long-chain omega-3 fats EPA and DHA, 250 mg a day is adequate for adults.',
    [3, 250],
  ),
  passage(
    'g-fat-03',
    'fat',
    'acsm_and_dc_2016',
    'For athletes, fat under 20% of energy for long periods is not advised: it narrows the diet and lowers the intake of fat-soluble vitamins and essential fatty acids.',
    [20],
  ),
  passage(
    'g-water-01',
    'water',
    'efsa_water_2010',
    'An adequate total water intake is 2.0 litres a day for women and 2.5 litres for men, from drinks and food together; food usually gives about 20% of it.',
    [2, 2.5, 20],
  ),
  passage(
    'g-water-02',
    'water',
    'efsa_water_2010',
    'Those amounts are for moderate temperatures and moderate activity; needs rise with heat and with the sweat lost in exercise.',
  ),
  passage(
    'g-water-03',
    'water',
    'acsm_and_dc_2016',
    'During exercise the aim is to keep the weight lost as sweat under 2% of body weight; afterwards, about 1.25 to 1.5 litres of fluid for each kg lost restores it. Drinking much more than is lost can dilute blood sodium (hyponatremia), which is dangerous.',
    [2, 1.25, 1.5],
  ),
  passage(
    'g-activity-01',
    'activity',
    'who_activity_2020',
    'Adults (18 to 64) should do 150 to 300 minutes of moderate aerobic activity a week, or 75 to 150 minutes of vigorous activity, or a mix of both.',
    [18, 64, 150, 300, 75],
  ),
  passage(
    'g-activity-02',
    'activity',
    'who_activity_2020',
    'Adults should also do muscle-strengthening activity of moderate or greater intensity, working all major muscle groups, on 2 or more days a week.',
    [2],
  ),
  passage(
    'g-activity-03',
    'activity',
    'who_activity_2020',
    'More than 300 minutes of moderate activity (or 150 of vigorous) a week brings further health benefits. Some activity is better than none, and replacing sitting time with any movement helps.',
    [300, 150],
  ),
  passage(
    'g-activity-04',
    'activity',
    'who_activity_2020',
    'From 65, adults should add varied activity that trains balance and strength on 3 or more days a week, to prevent falls.',
    [65, 3],
  ),
  passage(
    'g-activity-05',
    'activity',
    'who_activity_2020',
    'Children and adolescents (5 to 17) should average 60 minutes a day of moderate to vigorous activity, with vigorous and muscle-strengthening activity on 3 days a week.',
    [5, 17, 60, 3],
  ),
  passage(
    'g-resistance-01',
    'resistance',
    'acsm_progression_2009',
    'Rest between sets depends on the exercise and the load: at least 2 to 3 minutes for heavy multi-joint exercises such as squats or presses, and 1 to 2 minutes for lighter or single-joint exercises.',
    [2, 3, 1],
  ),
  passage(
    'g-resistance-02',
    'resistance',
    'acsm_progression_2009',
    'For muscle growth, novices and intermediates do well with moderate loads, about 70 to 85% of the one-repetition maximum for 8 to 12 repetitions, 1 to 3 sets per exercise, with 1 to 2 minutes of rest.',
    [70, 85, 8, 12, 1, 3, 2],
  ),
  passage(
    'g-resistance-03',
    'resistance',
    'acsm_progression_2009',
    'For strength, novices train with about 60 to 70% of the one-repetition maximum for 8 to 12 repetitions; advanced lifters cycle heavier loads, 80 to 100%.',
    [60, 70, 8, 12, 80, 100],
  ),
  passage(
    'g-resistance-04',
    'resistance',
    'acsm_progression_2009',
    'Training frequency: 2 to 3 days a week of whole-body sessions for novices, 3 to 4 days for intermediates and 4 to 6 days for advanced lifters, who often split muscle groups across days.',
    [2, 3, 4, 6],
  ),
  passage(
    'g-resistance-05',
    'resistance',
    'acsm_progression_2009',
    'Progression: when someone can do one or two repetitions more than planned on two sessions in a row, the load can rise by about 2 to 10%.',
    [2, 10],
  ),
  passage(
    'g-sleep-01',
    'sleep',
    'aasm_srs_sleep_2015',
    'Adults aged 18 to 60 should regularly sleep 7 hours or more a night for good health.',
    [18, 60, 7],
  ),
  passage(
    'g-sleep-02',
    'sleep',
    'aasm_srs_sleep_2015',
    'For those adults, sleeping under 7 hours on a regular basis is linked with weight gain, weaker immune function, worse performance and more errors and accidents.',
    [7],
  ),
  passage(
    'g-sleep-03',
    'sleep',
    'aasm_srs_sleep_2015',
    'More than 9 hours a night may be right for young adults, for people recovering from lost sleep and for people who are ill.',
    [9],
  ),
  passage(
    'g-lowbmi-01',
    'lowbmi',
    'glim_2019',
    'A BMI under 20 (under 22 from age 70) is one of the criteria health professionals use for malnutrition (18.5 and 20 for Asian populations), always together with a cause such as low intake or illness: it is not a diagnosis on its own. The app only uses it to apply no deficit.',
    [20, 22, 70, 18.5],
  ),
  passage(
    'g-lowbmi-02',
    'lowbmi',
    'glim_2019',
    'Losing more than 5% of body weight in 6 months without meaning to, or more than 10% over a longer time, is another of those criteria, which a health professional should look at.',
    [5, 6, 10],
  ),
];

// ── The app's own rules, from the code's constants ─────────────────────────────────────────────────

const pct = (ratio: number) => roundTo(ratio * 100, 2);
const range = (values: readonly number[]) => [Math.min(...values), Math.max(...values)] as const;
/** The light, moderate and hard MET of a kind, as the passage states them. */
const mets = (kind: keyof typeof ACTIVITY_MET) => {
  const { light, moderate, hard } = ACTIVITY_MET[kind];
  return { text: `${kind} ${light}, ${moderate} and ${hard}`, numbers: [light, moderate, hard] };
};
const proteinRange = (focus: keyof typeof PROTEIN_G_PER_KG) =>
  range(Object.values(PROTEIN_G_PER_KG[focus]));
/** One decimal always ("2.0"), as protein per kg is shown. */
const gkg = (value: number) => value.toFixed(1);

function appRules(): GuidelinePassage[] {
  const E = ENERGY_RULES;
  const job = JOB_FACTORS;
  const met = (['strength', 'cardio', 'sport', 'other'] as const).map(mets);
  const general = proteinRange('general_fitness');
  const muscle = proteinRange('hypertrophy');
  const [carbsHigh, carbsMid, carbsLow] = SPORT_CARBS_BANDS;
  const R = READINESS_RULES;
  const bands = REVIEW_RULES.bands;
  const hours = (minutes: number) => roundTo(minutes / 60, 1);

  return [
    passage(
      'g-targets-01',
      'targets',
      'app_rules',
      `The app estimates daily energy as resting energy (Mifflin-St Jeor) times an activity factor: a job factor (sedentary ${job.sedentary}, standing ${job.standing}, physical ${job.physical}) plus a training factor from the planned activities, capped at ${ACTIVITY_FACTOR_CEILING} in total. Accepted weekly-review corrections are then added. For a sex other than female or male, resting energy is the mean of the two equations.`,
      [job.sedentary, job.standing, job.physical, ACTIVITY_FACTOR_CEILING],
    ),
    passage(
      'g-targets-02',
      'targets',
      'app_rules',
      `The training factor adds, for each planned activity, its weekly hours times (MET − 1), divided by the ${HOURS_PER_WEEK} hours of a week. The MET covers a whole session with its rests, for a light, moderate and hard intensity: ${met.map((m) => m.text).join('; ')}.`,
      [1, HOURS_PER_WEEK, ...met.flatMap((m) => m.numbers)],
    ),
    passage(
      'g-targets-03',
      'targets',
      'app_rules',
      `To lose weight the app sets a deficit of ${pct(E.deficitRatio)}% of the estimated expenditure, at most ${E.deficitMaxKcal} kcal a day. With ${HIGH_TRAINING_LOAD_MINUTES} or more planned training minutes a week, or when training for sport performance, the deficit is ${pct(E.smallDeficitRatio)}%, at most ${E.smallDeficitMaxKcal} kcal, to protect performance and recovery.`,
      [
        pct(E.deficitRatio),
        E.deficitMaxKcal,
        HIGH_TRAINING_LOAD_MINUTES,
        pct(E.smallDeficitRatio),
        E.smallDeficitMaxKcal,
      ],
    ),
    passage(
      'g-targets-04',
      'targets',
      'app_rules',
      `To gain weight the app adds ${pct(E.surplusRatio)}% of the estimated expenditure, at most ${E.surplusMaxKcal} kcal a day; under ${SAFETY_RULES.adultAge} the surplus is at most ${pct(SAFETY_RULES.teenMaxSurplusRatio)}%.`,
      [
        pct(E.surplusRatio),
        E.surplusMaxKcal,
        SAFETY_RULES.adultAge,
        pct(SAFETY_RULES.teenMaxSurplusRatio),
      ],
    ),
    passage(
      'g-targets-05',
      'targets',
      'app_rules',
      `The calorie target never goes below the resting energy estimate or a minimum by sex: ${CALORIE_FLOOR.female} kcal for women, ${CALORIE_FLOOR.male} kcal for men and ${CALORIE_FLOOR.other} kcal otherwise. When that floor sets the target, the app says so.`,
      [CALORIE_FLOOR.female, CALORIE_FLOOR.male, CALORIE_FLOOR.other],
    ),
    passage(
      'g-targets-06',
      'targets',
      'app_rules',
      `The app applies no deficit under ${SAFETY_RULES.adultAge}, with a BMI under ${SAFETY_RULES.minBmi.under70} (under ${SAFETY_RULES.minBmi.from70} from age ${SAFETY_RULES.olderAge}), with a target weight below that BMI, or after an eating-disorder signal; it keeps the weight instead. After a low BMI, the deficit comes back only when the ${WEIGHT_TREND_RULES.windowDays}-day average weight is at least ${SAFETY_RULES.lowBmiRecoveryMargin} BMI points above the cut-off. During pregnancy or breastfeeding it computes no targets and refers to the midwife or doctor.`,
      [
        SAFETY_RULES.adultAge,
        SAFETY_RULES.minBmi.under70,
        SAFETY_RULES.minBmi.from70,
        SAFETY_RULES.olderAge,
        WEIGHT_TREND_RULES.windowDays,
        SAFETY_RULES.lowBmiRecoveryMargin,
      ],
    ),
    passage(
      'g-targets-07',
      'targets',
      'app_rules',
      `Protein is set per kg of reference weight by training focus and goal: ${gkg(general[0])} to ${gkg(general[1])} g/kg for general fitness and sport performance, ${gkg(muscle[0])} to ${gkg(muscle[1])} g/kg for muscle and strength, the top of each range while losing weight. From a BMI of ${REFERENCE_BMI_THRESHOLD}, the reference weight is the weight at BMI ${REFERENCE_BMI}. Protein stays at or under ${pct(E.proteinMaxKcalRatio)}% of the calories.`,
      [...general, ...muscle, REFERENCE_BMI_THRESHOLD, REFERENCE_BMI, pct(E.proteinMaxKcalRatio)],
    ),
    passage(
      'g-targets-08',
      'targets',
      'app_rules',
      `Fat is ${pct(E.fatKcalRatio)}% of the calories and at least ${E.fatMinGPerKg} g per kg of reference weight; carbohydrates fill the rest. Fibre is ${E.fiberGPer1000Kcal} g per 1000 kcal, at least ${E.fiberMinG} g a day.`,
      [pct(E.fatKcalRatio), E.fatMinGPerKg, E.fiberGPer1000Kcal, 1000, E.fiberMinG],
    ),
    passage(
      'g-targets-09',
      'targets',
      'app_rules',
      `When training for sport performance, carbohydrates have a daily minimum by planned training: ${carbsLow!.gPerKg} g/kg under ${carbsMid!.fromMinutes} minutes a week, ${carbsMid!.gPerKg} g/kg from ${carbsMid!.fromMinutes} and ${carbsHigh!.gPerKg} g/kg from ${carbsHigh!.fromMinutes}. Fat makes room for them, never under ${pct(E.fatMinKcalRatio)}% of the calories or ${E.fatMinGPerKg} g/kg; the calories do not change.`,
      [
        carbsLow!.gPerKg,
        carbsMid!.fromMinutes,
        carbsMid!.gPerKg,
        carbsHigh!.gPerKg,
        carbsHigh!.fromMinutes,
        pct(E.fatMinKcalRatio),
        E.fatMinGPerKg,
      ],
    ),
    passage(
      'g-review-01',
      'review',
      'app_rules',
      `From ${REVIEW_RULES.minHistoryDays} days after sign-up, the app reviews each finished week. It compares the week's average weight with the one two weeks before, and needs at least ${REVIEW_RULES.minWeightsPerWeek} weigh-ins in each of those weeks, food logged on ${REVIEW_RULES.minFoodDays} or more days of both of the last two weeks, and an average intake within ${pct(REVIEW_RULES.intakeTolerance)}% of the target.`,
      [
        REVIEW_RULES.minHistoryDays,
        REVIEW_RULES.minWeightsPerWeek,
        REVIEW_RULES.minFoodDays,
        pct(REVIEW_RULES.intakeTolerance),
      ],
    ),
    passage(
      'g-review-02',
      'review',
      'app_rules',
      `The review reads the weekly change of the average weight as a share of body weight. Losing weight: under ${pct(bands.lose.slowBelow)}% a week is slow and over ${pct(bands.lose.fastAbove)}% is fast. Keeping weight: a change beyond ${pct(bands.maintain.driftBeyond)}% a week is a drift. Gaining: under ${pct(bands.gain.slowBelow)}% is slow and over ${pct(bands.gain.fastAbove)}% is fast. Losing fast always asks for more energy.`,
      [
        pct(bands.lose.slowBelow),
        pct(bands.lose.fastAbove),
        pct(bands.maintain.driftBeyond),
        pct(bands.gain.slowBelow),
        pct(bands.gain.fastAbove),
      ],
    ),
    passage(
      'g-review-03',
      'review',
      'app_rules',
      `A review proposes at most one change, ${REVIEW_RULES.stepKcal} kcal up or down in the energy estimate, which the user accepts or rejects; all corrections together stay within ${REVIEW_RULES.calibrationMaxKcal} kcal either way. It never lowers calories under ${SAFETY_RULES.adultAge}, with a low BMI or after an eating-disorder signal, nor in a week with ${REVIEW_RULES.sleepStressDays} or more nights under ${hours(REVIEW_RULES.poorSleepMinutes)} hours of sleep or days of high stress. After a change, it proposes nothing until both weeks it compares start after the change, unless the weight falls fast.`,
      [
        REVIEW_RULES.stepKcal,
        REVIEW_RULES.calibrationMaxKcal,
        SAFETY_RULES.adultAge,
        REVIEW_RULES.sleepStressDays,
        hours(REVIEW_RULES.poorSleepMinutes),
      ],
    ),
    passage(
      'g-readiness-01',
      'readiness',
      'app_rules',
      `The daily check-in sets readiness. Sleep under ${R.veryShortSleepMinutes} minutes (${hours(R.veryShortSleepMinutes)} hours) is very short and under ${R.shortSleepMinutes} minutes (${hours(R.shortSleepMinutes)} hours) is short. Each of these is a reason on its own too: sleeping ${R.belowUsualMinutes} minutes (${hours(R.belowUsualMinutes)} hours) or more under one's usual sleep, and high stress. Very short sleep, or short sleep with high stress, makes the day low; any other reason makes it reduced.`,
      [
        R.veryShortSleepMinutes,
        hours(R.veryShortSleepMinutes),
        R.shortSleepMinutes,
        hours(R.shortSleepMinutes),
        R.belowUsualMinutes,
        hours(R.belowUsualMinutes),
      ],
    ),
    passage(
      'g-readiness-02',
      'readiness',
      'app_rules',
      `On a reduced or low day, a routine session loses one set from each exercise with ${R.minSetsPerExercise + 1} or more sets, never going under ${R.minSetsPerExercise}; on a low day it also leaves out the last exercise when there are more than ${R.minExercises}. Activities are best done at an easy pace. A good night never adds volume.`,
      [R.minSetsPerExercise + 1, R.minSetsPerExercise, R.minExercises],
    ),
    passage(
      'g-weight-01',
      'weight',
      'app_rules',
      `The weight trend uses the average of the last ${WEIGHT_TREND_RULES.windowDays} days once there are ${WEIGHT_TREND_RULES.minEntries} weigh-ins, and compares it with the ${WEIGHT_TREND_RULES.windowDays} days before. Losing more than ${pct(WEIGHT_TREND_RULES.fastLossRatio)}% of body weight a week shows a "losing fast" notice.`,
      [
        WEIGHT_TREND_RULES.windowDays,
        WEIGHT_TREND_RULES.minEntries,
        pct(WEIGHT_TREND_RULES.fastLossRatio),
      ],
    ),
  ];
}

/** Every passage of `guidelines-v1`, published guidelines first. */
export const GUIDELINES: readonly GuidelinePassage[] = [...PUBLISHED, ...appRules()];

const BY_ID = new Map(GUIDELINES.map((p) => [p.id, p]));

export function guidelinePassage(id: string): GuidelinePassage | null {
  return BY_ID.get(id) ?? null;
}
