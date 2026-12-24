import type { InsightPattern, InsightsAiOutput, SafetyFlag } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import {
  formatHoursMinutes,
  insightAction,
  insightPeriod,
  insightsSlice,
  insightTextsFromAi,
  insightWords,
  weekdayPlural,
} from './texts';

const common = { passages: [] as string[], limits: [] as InsightPattern['limits'] };
const EFFORT: InsightPattern = {
  kind: 'sleep_effort',
  ...common,
  passages: ['g-sleep-02'],
  rpeShort: 8.1,
  rpeRest: 6.8,
  sessionsShort: 4,
  sessionsRest: 9,
};
const PROTEIN: InsightPattern = {
  kind: 'protein_gap',
  ...common,
  passages: ['g-protein-01'],
  averageG: 95,
  targetG: 130,
  weeks: 3,
};
const FACTS = {
  sleep_effort:
    'Tus entrenos tras dormir menos de 6 h te han costado más: 8,1 de esfuerzo frente a 6,8.',
  protein_gap: 'Tu proteína media es de 95 g; tu objetivo es de 130 g.',
} as Record<string, string>;

const slice = (patterns: InsightPattern[] = [EFFORT, PROTEIN], safetyFlags: SafetyFlag[] = []) =>
  insightsSlice({
    profile: { goal: 'maintain', trainingFocus: null, birthDate: '1990-05-01', safetyFlags },
    patterns,
    factOf: (p) => FACTS[p.kind]!,
    locale: 'es',
    today: '2026-12-23',
  });

const GOOD: InsightsAiOutput = {
  opening: 'Esta semana destacan tu descanso y la proteína.',
  facts: [
    {
      ref: 1,
      text: 'Los entrenos tras noches de menos de 6 h coinciden con más esfuerzo: 8,1 frente a 6,8.',
      idea: 'Si te encaja, puedes dejar las sesiones duras para los días en que duermes mejor.',
      cited: ['g-sleep-02'],
    },
    {
      ref: 2,
      text: 'Tomas 95 g de proteína de media y tu objetivo es 130 g.',
      idea: 'Una opción es sumar yogur o legumbres a la merienda.',
      cited: ['g-protein-01'],
    },
  ],
};
type Prefs = Parameters<typeof insightTextsFromAi>[1]['prefs'];
const EATS_ALL: NonNullable<Prefs> = {
  dietType: 'omnivore',
  allergies: [],
  dislikes: [],
  restrictions: [],
};
const check = (output: InsightsAiOutput, s = slice(), prefs: Prefs = EATS_ALL) =>
  insightTextsFromAi(output, { slice: s, flags: [], prefs });
/** The first fact's text and idea after the checks. */
const effort = (over: Partial<InsightsAiOutput['facts'][number]>) =>
  check({ ...GOOD, facts: [{ ...GOOD.facts[0]!, ...over }, GOOD.facts[1]!] }).texts.facts[0]!;
const protein = (over: Partial<InsightsAiOutput['facts'][number]>) =>
  check({ ...GOOD, facts: [GOOD.facts[0]!, { ...GOOD.facts[1]!, ...over }] }).texts.facts[1]!;

describe('the values of the fixed wording (spec 035 AC1)', () => {
  it('formats times and weekdays', () => {
    expect([380, 420, 45].map(formatHoursMinutes)).toEqual(['6 h 20 min', '7 h', '45 min']);
    expect([1, 6, 7].map((d) => weekdayPlural(d, 'es'))).toEqual([
      'los lunes',
      'los sábados',
      'los domingos',
    ]);
    expect(weekdayPlural(4, 'en')).toBe('Thursdays');
  });

  it('says the period of a fact and where to act on it', () => {
    expect(insightPeriod('sleep_change')).toBe('recent');
    expect(insightPeriod('activity_level')).toBe('month');
    expect(insightPeriod('sleep_effort')).toBe('long');
    expect(insightAction(PROTEIN)).toBe('food');
    expect(insightAction(EFFORT)).toBeNull();
    expect(insightAction({ ...PROTEIN, limits: ['no_idea', 'ask_doctor'] })).toBeNull();
  });

  it('chooses the wording by the direction and formats the numbers', () => {
    const sleep = { kind: 'sleep_change' as const, ...common, averageMinutes: 380 };
    expect(insightWords({ ...sleep, beforeMinutes: 425 }, 'es')).toEqual({
      wording: 'sleep_less',
      values: { average: '6 h 20 min', change: '45 min' },
    });
    expect(insightWords({ ...sleep, beforeMinutes: 340 }, 'es').wording).toBe('sleep_more');
    expect(insightWords(EFFORT, 'es').values).toEqual({ short: '8,1', rest: '6,8' });
    expect(insightWords(EFFORT, 'en').values.short).toBe('8.1');
  });
});

describe('the slice (AC13, AC16)', () => {
  it('marks the coincidences, the ideas and the passages', () => {
    const s = slice([EFFORT, { ...PROTEIN, limits: ['no_idea'] }]);
    expect(s.facts.map((f) => [f.ref, f.coincidence, f.ideaAllowed])).toEqual([
      [1, true, true],
      [2, false, false],
    ]);
    expect(s.facts[0]!.passages[0]).toMatchObject({ id: 'g-sleep-02' });
    expect(Object.keys(s)).toEqual(['locale', 'ageBand', 'goal', 'focus', 'facts']);
  });
});

describe('the checks of the AI texts (AC9)', () => {
  it('keeps texts that say only what the facts say', () => {
    expect(check(GOOD)).toEqual({
      texts: {
        locale: 'es',
        opening: GOOD.opening,
        facts: [
          { kind: 'sleep_effort', ...GOOD.facts[0], ref: undefined },
          { kind: 'protein_gap', ...GOOD.facts[1], ref: undefined },
        ],
      },
      dropped: 0,
    });
  });

  it('drops a number that is in no fact or cited passage, and keeps the rest', () => {
    expect(protein({ text: 'Te faltan 35 g de proteína.' })).toEqual({
      kind: 'protein_gap',
      text: null,
      idea: null,
      cited: [],
    });
    expect(effort({}).text).not.toBeNull();
    expect(protein({ text: 'Tomas noventa gramos de proteína.' }).text).toBeNull();
    expect(protein({ text: 'Lo habitual es de 1,4 a 2 g por kg.' }).text).not.toBeNull();
    expect(protein({ text: 'Lo habitual es de 1,4 a 2 g por kg.', cited: [] }).text).toBeNull();
  });

  it('drops a cause told about a coincidence, in the text and in the opening', () => {
    for (const text of [
      'Entrenas peor porque duermes menos de 6 h.',
      'Dormir poco hace que tus entrenos cuesten más.',
      'El mal descanso empeora tus sesiones.',
      'Short nights make your sessions harder because of fatigue.',
    ]) {
      expect(effort({ text }).text, text).toBeNull();
    }
    const opening = 'Tu descanso causa que entrenes con más esfuerzo.';
    expect(check({ ...GOOD, opening }).texts.opening).toBeNull();
    for (const text of [
      'Dormir poco afecta a tu esfuerzo.',
      'Duermes menos por el estrés.',
      'El estrés te está quitando sueño.',
      'Dormiste poco, así que te costó más.',
      'Short nights are making your sessions harder.',
      'Stress is cutting your sleep short.',
    ]) {
      expect(effort({ text }).text, text).toBeNull();
    }
    const disclaimer = 'Coinciden en tus registros; no significa que una cosa cause la otra.';
    expect(effort({ text: disclaimer }).text).toBe(disclaimer);
    expect(protein({ text: 'La proteína ayuda porque repara el músculo.' }).text).not.toBeNull();
  });

  it('drops orders, more training, eating less, weight, supplements, reproach and diagnoses', () => {
    for (const text of [
      'Deberías dormir más.',
      'Tienes que tomar más proteína.',
      'Entrena más esta semana.',
      'Come menos por la noche.',
      'Así podrás perder peso.',
      'La melatonina ayuda a descansar.',
      'Te has saltado la proteína.',
      'Puede ser insomnio.',
      '¡Enhorabuena por tu semana!',
      '¡Gran trabajo!',
      'Sigue así con tus entrenos.',
      'No has cumplido los jueves.',
      'Puedes cenar menos para descansar mejor.',
      'Quizás te encaje cenar más ligero.',
      'Puedes entrenar un día más.',
      'You could fit in an extra session on Saturday.',
      'Podrías aumentar el volumen de tus entrenos.',
      'Acuéstate antes esta semana.',
      'Duerme más.',
      'Dormir poco se asocia con aumento de peso.',
      'Podría ser un trastorno del sueño.',
      'Puedes tomar un café antes de entrenar.',
    ]) {
      expect(protein({ text }).text, text).toBeNull();
    }
  });

  it('keeps harmless sentences that look like the blocked ones', () => {
    for (const text of [
      'Podrías bajar la intensidad los días que duermes poco.',
      'Tus entrenos suman bastante estas semanas.',
      'No tienes que cambiar nada.',
      'In addition, your sessions moved.',
    ]) {
      expect(protein({ text }).text, text).toBe(text);
    }
    // Two facts: the opening may count them in words
    const opening = (text: string) => check({ ...GOOD, opening: text }).texts.opening;
    expect(opening('Esta semana destacan dos cosas.')).not.toBeNull();
    expect(opening('Esta semana destacan tres cosas.')).toBeNull();
  });

  it('never names a food the person does not eat, nor alcohol', () => {
    const idea = (prefs: Prefs, text: string) =>
      check({ ...GOOD, facts: [GOOD.facts[0]!, { ...GOOD.facts[1]!, idea: text }] }, slice(), prefs)
        .texts.facts[1]!.idea;
    const yogurt = 'Una opción es sumar yogur a la merienda.';
    const nuts = 'Podrías llevar un puñado de nueces a media tarde.';
    expect(idea(EATS_ALL, yogurt)).toBe(yogurt);
    expect(idea({ ...EATS_ALL, allergies: ['lactose'] }, yogurt)).toBeNull();
    expect(idea({ ...EATS_ALL, allergies: ['nuts'] }, nuts)).toBeNull();
    expect(idea({ ...EATS_ALL, dietType: 'vegan' }, yogurt)).toBeNull();
    expect(idea(null, yogurt)).toBeNull();
    expect(idea(EATS_ALL, 'Quizás una copa de vino te relaje.')).toBeNull();
  });

  it('takes no number in an idea, and none stated after an order', () => {
    expect(protein({ idea: 'Una opción es llegar a 130 g.' }).idea).toBeNull();
    expect(protein({ idea: 'Acuéstate antes; quizás lo notes.' }).idea).toBeNull();
  });

  it('takes the idea away when a flag came after the facts were stored', () => {
    const plan: InsightPattern = {
      kind: 'plan_weekday',
      ...common,
      weekday: 4,
      done: 2,
      planned: 5,
      restDone: 9,
      restPlanned: 10,
    };
    expect(slice([plan]).facts[0]!.ideaAllowed).toBe(true);
    expect(slice([plan], ['injury']).facts[0]!.ideaAllowed).toBe(false);
  });

  it('takes an idea only when it is optional and allowed', () => {
    expect(protein({ idea: 'Toma yogur en la merienda.' })).toMatchObject({ idea: null });
    expect(protein({ idea: 'Toma yogur en la merienda.' }).text).not.toBeNull();
    const s = slice([EFFORT, { ...PROTEIN, limits: ['no_idea'] }]);
    expect(check(GOOD, s).texts.facts[1]!.idea).toBeNull();
    expect(protein({ idea: null })).toMatchObject({ idea: null });
  });

  it('drops a citation that is not of its fact, a missing fact and an unknown one', () => {
    expect(protein({ cited: ['g-sleep-02'] }).text).toBeNull();
    const only = check({ ...GOOD, facts: [{ ...GOOD.facts[0]!, ref: 7 }] });
    expect(only.texts.facts.map((f) => f.text)).toEqual([null, null]);
    expect(only.dropped).toBe(3);
  });

  it('moves the markers to the citations and cuts a long text at a sentence', () => {
    const marked = effort({ text: 'Coinciden en tus registros [g-sleep-02].', cited: [] });
    expect(marked).toMatchObject({ text: 'Coinciden en tus registros.', cited: ['g-sleep-02'] });
    const long = `${'Tu proteína se queda por debajo de tu objetivo. '.repeat(8)}`;
    expect(protein({ text: long }).text!.length).toBeLessThanOrEqual(240);
  });
});
