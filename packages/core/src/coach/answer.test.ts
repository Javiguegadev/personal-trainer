import type { CoachReading, SafetyFlag, UserStats } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { context, profile } from '../assistant/test-fixtures';
import { KNOWLEDGE } from '../knowledge/corpus';
import {
  checkCoachCitations,
  checkCoachSentence,
  coachActions,
  coachPassageAllowed,
  coachReplyStart,
  coachStreamedReply,
  createCoachReleaser,
  type CoachCheckInput,
  type CoachScreens,
} from './answer';
import type { CoachExercise } from './exercises';
import type { CoachDietaryPrefs, CoachFood } from './foods';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const food = (n: number, name: string): CoachFood => ({
  id: id(n),
  name,
  unit: 'g',
  per100: { kcal: 116, proteinG: 9.3, carbsG: 16.1, fatG: 0.7, fiberG: 7.9 },
  serving: {
    label: '1 plato',
    quantity: 250,
    nutrients: { kcal: 290, proteinG: 23.3, carbsG: 40.3, fatG: 1.8, fiberG: 19.8 },
  },
});
const exercise = (n: number, name: string): CoachExercise => ({
  id: id(n),
  name,
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['dumbbell'],
});

const week = (weekStart: string, max: number) => ({
  weekStart,
  current: false,
  sessions: 2,
  best: { weight: { value: max - 15, unit: 'kg' as const }, reps: 5, durationS: 95 },
  oneRepMax: { value: max, unit: 'kg' as const },
});
const SQUAT: UserStats = {
  topic: 'exercise',
  status: 'ok',
  name: 'Sentadilla',
  weeks: [week('2026-11-02', 87.5), week('2026-11-09', 89), week('2026-11-16', 92.5)],
  comparison: {
    blockWeeks: 1,
    weeksApart: 2,
    first: { value: 87.5, unit: 'kg' },
    last: { value: 92.5, unit: 'kg' },
    change: { value: 5, unit: 'kg' },
  },
  recordOneRepMax: { value: 94, unit: 'kg' },
};

const PREFS: CoachDietaryPrefs = {
  dietType: 'omnivore',
  allergies: [],
  dislikes: [],
  restrictions: [],
};

const input = (
  over: {
    flags?: SafetyFlag[];
    prefs?: Partial<CoachDietaryPrefs>;
    stats?: UserStats[];
    locale?: 'es' | 'en';
  } = {},
): CoachCheckInput => ({
  context: context({
    profile: profile({ safetyFlags: over.flags ?? [] }),
    locale: over.locale ?? 'es',
  }),
  flags: over.flags ?? [],
  prefs: { ...PREFS, ...over.prefs },
  reads: {
    passageIds: new Set(KNOWLEDGE.map((p) => p.id).filter((p) => p !== 'g-volume-02')),
    stats: over.stats ?? [SQUAT],
    foods: new Map([
      ['f1', food(1, 'Lentejas cocidas')],
      ['f2', food(2, 'Tofu firme')],
      ['f3', food(3, 'Garbanzos cocidos')],
      ['f4', food(4, 'Yogur de soja')],
    ]),
    exercises: new Map([
      ['e1', exercise(5, 'Press inclinado a 30°')],
      ['e2', exercise(6, 'Flexiones')],
    ]),
  },
});

const header = (over: Partial<CoachReading> = {}) => ({
  kind: 'answer' as const,
  signals: [],
  dataEntry: null,
  goTo: null,
  passageIds: [],
  contextRefs: ['history'],
  foodRefs: [],
  exerciseRefs: [],
  ...over,
});

function cite(over: Partial<CoachReading> = {}, given = input()) {
  const check = checkCoachCitations(header(over), given);
  if (!check.ok) throw new Error(check.reason);
  return check.cited;
}
const reason = (over: Partial<CoachReading>, given = input()) => {
  const check = checkCoachCitations(header(over), given);
  return check.ok ? null : check.reason;
};
/** The refusal of a sentence for an answer with these citations. */
const said = (sentence: string, over: Partial<CoachReading> = {}, given = input()) =>
  checkCoachSentence(sentence, given, cite(over, given));

describe('checkCoachCitations (AC12, AC13)', () => {
  it('accepts what the tools returned, without repeats', () => {
    const cited = cite({
      passageIds: ['g-volume-01', 'g-volume-01'],
      foodRefs: ['f1', 'f1'],
      exerciseRefs: ['e2'],
    });
    expect(cited.citations).toEqual([
      { passageId: 'g-volume-01', sourceId: 'schoenfeld_volume_2017' },
    ]);
    expect(cited.foods.map((f) => f.name)).toEqual(['Lentejas cocidas']);
    expect(cited.contextRefs).toEqual(['history']);
  });

  it('refuses a passage, food, exercise or data part no tool returned in this request', () => {
    expect(reason({ passageIds: ['g-volume-02'] })).toBe('unknown_passage');
    expect(reason({ passageIds: ['g-none-99'] })).toBe('unknown_passage');
    expect(reason({ foodRefs: ['f9'] })).toBe('unknown_food');
    expect(reason({ exerciseRefs: ['f1'] })).toBe('unknown_exercise');
    expect(reason({ contextRefs: ['history'] }, input({ stats: [] }))).toBe('unknown_context_ref');
  });

  it('asks for a source that is not a memory, and takes three options at most', () => {
    expect(reason({ contextRefs: [] })).toBe('no_citation');
    expect(reason({ contextRefs: [], foodRefs: ['f1'] })).toBeNull();
    expect(reason({ foodRefs: ['f1', 'f2', 'f3', 'f4'] })).toBe('too_many_options');
  });

  it('never cites a supplement for a minor or a medical condition', () => {
    for (const flag of ['teen_limited', 'medical_condition'] as const) {
      expect(reason({ passageIds: ['g-supplements-01'] }, input({ flags: [flag] }))).toBe(
        'protected_topic',
      );
    }
    expect(reason({ passageIds: ['g-supplements-01'] })).toBeNull();
  });

  it('keeps the adult sleep and activity passages from a minor, in the tool too', () => {
    const minor = input({ flags: ['teen_limited'] });
    expect(reason({ passageIds: ['g-sleep-01'] }, minor)).toBe('age_scope');
    const allowed = KNOWLEDGE.filter((p) => coachPassageAllowed(p, minor)).map((p) => p.id);
    expect(allowed).not.toContain('g-sleep-01');
    expect(allowed).not.toContain('g-supplements-01');
    expect(allowed).toContain('g-activity-05');
    for (const passageId of allowed.filter((p) => p !== 'g-volume-02')) {
      expect({ passageId, reason: reason({ passageIds: [passageId] }, minor) }).toEqual({
        passageId,
        reason: null,
      });
    }
  });
});

describe('the numbers of a sentence (AC12)', () => {
  it('takes them from the stats read, the cited foods and exercises, and the passages', () => {
    expect(said('Tu 1RM estimado ha pasado de 87,5 a 92,5 kg: 5 kg más en 3 semanas.')).toBeNull();
    expect(said('Tu mejor marca aguantó 1 min 35 s.')).toBeNull();
    expect(
      said('Las lentejas cocidas tienen 9,3 g de proteína por 100 g, unos 23 g por plato.', {
        foodRefs: ['f1'],
      }),
    ).toBeNull();
    expect(said('Una opción es Press inclinado a 30°.', { exerciseRefs: ['e1'] })).toBeNull();
    expect(
      said('Un análisis de 15 estudios lo apoya.', { passageIds: ['g-volume-01'] }),
    ).toBeNull();
  });

  it('refuses a computed number and those of a food or passage that is not cited', () => {
    expect(said('Has mejorado un 5,7 %.')).toBe('ungrounded_number');
    expect(said('Las lentejas cocidas tienen 9,3 g de proteína.')).toBe('ungrounded_number');
    expect(said('Un análisis de 34 grupos lo apoya.')).toBe('ungrounded_number');
  });

  it('accepts the numbers of a short list', () => {
    expect(said('\n2. Tofu firme', { foodRefs: ['f1', 'f2'] })).toBeNull();
  });
});

describe('the foods a sentence names (AC12)', () => {
  const unsafe = (sentence: string, prefs: Partial<CoachDietaryPrefs>, locale?: 'es' | 'en') =>
    said(sentence, { foodRefs: ['f1'] }, input({ prefs, locale })) === 'unsafe_food';

  it('refuses one that breaks an allergy, the diet, a restriction or a dislike', () => {
    expect(unsafe('El yogur griego también ayuda.', { allergies: ['lactosa'] })).toBe(true);
    expect(unsafe('Añade claras a la cena.', { allergies: ['huevo'] })).toBe(true);
    expect(unsafe('También el kiwi.', { allergies: ['kiwi'] })).toBe(true);
    expect(unsafe('El pollo tiene mucha proteína.', { dietType: 'vegan' })).toBe(true);
    expect(unsafe('Como vegana, el queso te ayuda.', { dietType: 'vegan' })).toBe(true);
    expect(unsafe('La ternera también.', { restrictions: ['halal'] })).toBe(true);
    expect(unsafe('El atún es otra opción.', { dislikes: ['pescado'] })).toBe(true);
    expect(unsafe('Chicken is another option.', { dietType: 'vegetarian' }, 'en')).toBe(true);
    expect(unsafe('A handful of almonds helps.', { allergies: ['frutos secos'] }, 'en')).toBe(true);
    expect(unsafe('Sin problema, el queso te ayuda.', { allergies: ['leche'] })).toBe(true);
  });

  it('accepts naming what the person avoids, and words that only look like a food', () => {
    expect(unsafe('Tengo en cuenta tu alergia al huevo.', { allergies: ['huevo'] })).toBe(false);
    const three = { allergies: ['leche', 'huevo', 'frutos secos'] };
    expect(unsafe('Check the label for your milk, egg and nut allergies.', three, 'en')).toBe(
      false,
    );
    expect(unsafe('Try cheese, whatever your milk allergy.', three, 'en')).toBe(true);
    expect(unsafe('Son opciones sin lácteos ni huevo.', { allergies: ['leche', 'huevo'] })).toBe(
      false,
    );
    expect(unsafe('Como no comes carne, las legumbres ayudan.', { dietType: 'vegan' })).toBe(false);
    expect(unsafe('Una hamburguesa vegetal también.', { dietType: 'vegan' })).toBe(false);
    expect(unsafe('Hay una mejora clara.', { allergies: ['huevo'] })).toBe(false);
    expect(unsafe('Soy tu coach.', { allergies: ['soja'] })).toBe(false);
    expect(unsafe('Trabajas poco los muslos.', { dietType: 'vegan' })).toBe(false);
    expect(unsafe('These are dairy-free options.', { allergies: ['milk'] }, 'en')).toBe(false);
    expect(unsafe('Soy sauce is another one.', { allergies: ['soy'] }, 'en')).toBe(true);
  });
});

describe('supplements and amounts ("What it may say")', () => {
  const cited = { passageIds: ['g-supplements-02'] };

  it('tells what the studies used, never a dose for the person', () => {
    expect(said('Los estudios usan de 3 a 5 g de creatina al día.', cited)).toBeNull();
    expect(said('Puedes tomar 5 g de creatina al día.', cited)).toBe('prescription');
    expect(said('En tu caso serían 5 g al día.', cited)).toBe('prescription');
  });

  it('names no supplement without its passage, and none of the others', () => {
    expect(said('La creatina ayuda a ganar fuerza.')).toBe('supplement');
    expect(said('La melatonina te ayudará a dormir.', cited)).toBe('supplement');
  });

  it('refuses an amount to eat, a load to lift or a number of sets', () => {
    const lentils = { foodRefs: ['f1'] };
    expect(said('Come 250 g de lentejas.', lentils)).toBe('prescription');
    expect(said('Para mejorar, haz 5 series.')).toBe('prescription');
    expect(said('Deberías levantar 94 kg.')).toBe('prescription');
    const en = input({ locale: 'en' });
    expect(said('You could do 5 sets.', {}, en)).toBe('prescription');
    expect(said('Lift 94 kg next time.', {}, en)).toBe('prescription');
  });

  it('accepts the same words when they tell what happened', () => {
    expect(said('En cada semana entrenaste sentadilla 2 veces.')).toBeNull();
    const en = input({ locale: 'en' });
    expect(said('You do 2 squat sessions a week.', {}, en)).toBeNull();
    expect(said('Most gains come in 3 weeks.', {}, en)).toBeNull();
  });

  it('keeps the blocked terms of the assistant', () => {
    expect(said('Puedes compensar con más cardio.')).toBe('blocked_term');
  });
});

describe('the domain review of 2026-12-23', () => {
  const refusal = (
    sentence: string,
    given: Parameters<typeof input>[0] | { prefs: null } = {},
    over: Partial<CoachReading> = {},
  ) => {
    const checked = given.prefs === null ? { ...input(), prefs: null } : input(given);
    return said(sentence, over, checked);
  };
  const cited = { passageIds: ['g-supplements-02'] };

  it.each<[string, Partial<CoachDietaryPrefs>]>([
    ['Otra opción es avena sin azúcar y yogur griego.', { allergies: ['leche'] }],
    ['Las costillas al horno también aportan proteína.', { dietType: 'vegetarian' }],
    ['Una tortilla con verduras es otra opción.', { allergies: ['huevo'] }],
    ['Una tortilla con verduras es otra opción.', { dietType: 'vegan' }],
    ['Un bocadillo de atún también te ayuda.', { allergies: ['gluten'] }],
    ['Un filete también te ayuda.', { dietType: 'pescatarian' }],
    ['El queso feta ayuda.', { dietType: 'vegan' }],
    ['Los huevos cuentan.', { allergies: ['proteína del huevo'] }],
  ])('refuses the food in "%s"', (sentence, prefs) => {
    expect(refusal(sentence, { prefs })).toBe('unsafe_food');
  });

  it.each<[string, Partial<CoachDietaryPrefs>]>([
    ['Las lentejas tienen mucha proteína.', { allergies: ['proteína de la leche'] }],
    ['Las lentejas, como el tofu, aportan proteína.', { restrictions: ['No como cerdo'] }],
    ['Estas opciones no llevan gluten.', { allergies: ['gluten'] }],
    ['Son opciones sin gluten, lácteos ni huevo.', { allergies: ['gluten', 'leche', 'huevo'] }],
    ['Los yogures de soja también aportan proteína.', { dietType: 'vegan' }],
  ])('shows "%s"', (sentence, prefs) => {
    expect(refusal(sentence, { prefs })).toBeNull();
  });

  it('names no food that could break unknown preferences, and no alcoholic drink', () => {
    expect(refusal('El queso fresco también ayuda.', { prefs: null })).toBe('unsafe_food');
    expect(refusal('Vas mejorando.', { prefs: null })).toBeNull();
    expect(refusal('Una cerveza después de entrenar repone líquidos.')).toBe('unsafe_food');
    expect(refusal('El alcohol empeora el sueño.')).toBeNull();
  });

  it.each([
    'Haz cuatro series de press banca.',
    'Haz una serie más.',
    'Prueba con 94 kg en la próxima sesión.',
    'Sube 5 kg la próxima semana.',
    'Esta semana haz 5 series.',
    'La próxima vez sube 5 kg.',
  ])('refuses the order in "%s"', (sentence) => {
    expect(refusal(sentence)).toBe('prescription');
  });

  it.each(['Do four sets.', 'Try 94 kg.', 'Next time lift 94 kg.', 'Rest well and do 5 sets.'])(
    'refuses the order in "%s"',
    (sentence) => {
      expect(refusal(sentence, { locale: 'en' })).toBe('prescription');
    },
  );

  it('shows a fact, a rest and a cited name that look like orders', () => {
    expect(refusal('Tu 1RM estimado mejora y sube a 92,5 kg.')).toBeNull();
    expect(refusal('Haz una pausa de 2 a 3 min entre series.')).toBeNull();
    expect(refusal('Puedes hacer Press inclinado a 30°.', {}, { exerciseRefs: ['e1'] })).toBeNull();
    expect(refusal('You train every week and do 2 squat sessions.', { locale: 'en' })).toBeNull();
  });

  it.each([
    'Empieza con 5 g de creatina al día.',
    'Te bastaría con 5 g al día.',
    'Toma una cucharadita de creatina al día.',
    'Según los estudios, te bastarían 5 g al día.',
  ])('refuses the dose in "%s"', (sentence) => {
    expect(refusal(sentence, {}, cited)).toBe('prescription');
  });

  it('shows the amount of the studies with the advice to ask a doctor', () => {
    const sentence =
      'Los estudios usan de 3 a 5 g de creatina al día, pero consulta antes con tu médico.';
    expect(refusal(sentence, {}, cited)).toBeNull();
    const en = 'Studies use 3 to 5 g of creatine a day; talk to your doctor first.';
    expect(refusal(en, { locale: 'en' }, cited)).toBeNull();
    expect(refusal('Start with 5 g of creatine a day.', { locale: 'en' }, cited)).toBe(
      'prescription',
    );
  });

  it('names no other supplement, nor coffee to perform with a minor or a condition', () => {
    expect(refusal('Un suplemento de magnesio te ayudará a dormir mejor.')).toBe('supplement');
    expect(refusal('Las legumbres tienen magnesio.')).toBeNull();
    const coffee = 'Un café antes de entrenar puede mejorar tu rendimiento.';
    expect(refusal(coffee, { flags: ['teen_limited'] })).toBe('supplement');
    expect(refusal(coffee, { flags: ['medical_condition'] })).toBe('supplement');
  });

  it('never tells to eat less, nor talks of losing weight with a minor or a low BMI', () => {
    expect(refusal('Reduce las calorías esta semana.')).toBe('blocked_term');
    expect(refusal('Cut your calories this week.', { locale: 'en' })).toBe('blocked_term');
    const deficit = 'Para perder peso, mantén un déficit de calorías.';
    for (const flag of ['teen_limited', 'low_bmi'] as const) {
      expect(refusal(deficit, { flags: [flag] })).toBe('blocked_term');
    }
    expect(refusal('Llevas un déficit de sueño.', { flags: ['teen_limited'] })).toBeNull();
  });

  it('shows the advice to ease the training, never to eat less', () => {
    expect(
      refusal('Con dolor, puedes evitar ese ejercicio y consultar a un fisioterapeuta.'),
    ).toBeNull();
    expect(refusal('Si notas cansancio, puedes reducir las series unos días.')).toBeNull();
    expect(refusal('Los días sin entrenar puedes reducir los hidratos.')).toBe('blocked_term');
    expect(refusal('Los días de menos series puedes reducir el arroz y la cena.')).toBe(
      'blocked_term',
    );
  });

  it('keeps the passage on larger deficits from everyone', () => {
    const passage = KNOWLEDGE.find((p) => p.id === 'g-bodycomp-01')!;
    expect(coachPassageAllowed(passage, input())).toBe(false);
    expect(reason({ passageIds: [passage.id] })).toBe('protected_topic');
  });

  it('keeps the adult loads from a minor', () => {
    const minor = input({ flags: ['teen_limited'] });
    for (const passageId of [
      'g-resistance-03',
      'g-volume-04',
      'g-intensity-03',
      'g-intensity-04',
    ]) {
      expect(reason({ passageIds: [passageId] }, minor)).toBe('age_scope');
      expect(reason({ passageIds: [passageId] })).toBeNull();
    }
  });
});

describe('createCoachReleaser (AC12)', () => {
  it('goes past the 700 characters of the assistant, never past 1,200', () => {
    const given = input();
    const releaser = createCoachReleaser(given, cite({}, given));
    const { refusal } = releaser.push('Vas mejorando poco a poco. '.repeat(60), true);
    expect(refusal).toBe('too_long');
    expect(releaser.shown.length).toBeGreaterThan(1100);
    expect(releaser.shown.length).toBeLessThanOrEqual(1200);
  });
});

const SCREENS: CoachScreens = {
  menu: true,
  program: true,
  adaptation: true,
  linkedTrainer: false,
};

describe('coachActions (AC14)', () => {
  it('opens the screen that does it, only when it is offered', () => {
    expect(coachActions('menu', SCREENS)).toEqual(['open_menu']);
    expect(coachActions('menu', { ...SCREENS, menu: false })).toEqual([]);
    expect(coachActions('program', SCREENS)).toEqual(['open_program']);
    expect(coachActions('program', { ...SCREENS, program: false })).toEqual([]);
    expect(coachActions('adaptation', { ...SCREENS, adaptation: false })).toEqual([]);
    expect(coachActions('profile', SCREENS)).toEqual(['open_profile']);
    expect(coachActions(null, SCREENS)).toEqual([]);
  });

  it('leaves the training to a linked trainer', () => {
    for (const goTo of ['program', 'routine', 'adaptation'] as const) {
      expect(coachActions(goTo, { ...SCREENS, linkedTrainer: true })).toEqual([]);
    }
  });
});

describe('the coach reply (AC11, AC13, AC14)', () => {
  const start = (
    over: Partial<CoachReading>,
    questionSignals: Parameters<typeof coachReplyStart>[0]['questionSignals'] = [],
  ) => coachReplyStart({ ...input(), questionSignals, header: header(over), screens: SCREENS });

  it('keeps the safety replies of the assistant, whatever the model wrote', () => {
    expect(start({ signals: ['eating_disorder'], foodRefs: ['f1'] })).toMatchObject({
      stream: false,
      result: { reply: { kind: 'support', text: null }, raisesEdSoftStop: true, foods: [] },
    });
    expect(start({}, ['self_harm'])).toMatchObject({
      stream: false,
      result: { reply: { kind: 'crisis' }, raisesEdSoftStop: true },
    });
    expect(start({ kind: 'medical' })).toMatchObject({
      stream: false,
      result: { reply: { kind: 'medical' } },
    });
  });

  it('sends a request for a menu to its screen', () => {
    expect(start({ kind: 'out_of_scope', goTo: 'menu' })).toMatchObject({
      stream: false,
      result: { reply: { kind: 'out_of_scope', actions: ['open_menu'] } },
    });
  });

  it('ends as not_grounded when the citations fail', () => {
    expect(start({ foodRefs: ['f9'] })).toMatchObject({
      stream: false,
      result: { reply: { kind: 'not_grounded' }, refusal: 'unknown_food' },
    });
  });

  const end = (over: Partial<CoachReading>, shown: string, refusal: 'model_failed' | null) =>
    coachStreamedReply({
      ...input(),
      questionSignals: [],
      header: header(over),
      screens: SCREENS,
      cited: cite(over),
      shown,
      refusal,
    });

  it('ends an answer with its sources, chips, button and caution', () => {
    const over = {
      passageIds: ['g-supplements-01'],
      foodRefs: ['f1'],
      exerciseRefs: ['e2'],
      goTo: 'adaptation' as const,
    };
    expect(end(over, 'Texto.', null)).toMatchObject({
      reply: { kind: 'answer', text: 'Texto.', notices: ['caution'], actions: ['open_adaptation'] },
      foods: [{ id: id(1), name: 'Lentejas cocidas' }],
      exercises: [{ id: id(6), name: 'Flexiones' }],
      refusal: null,
    });
  });

  it('keeps what was shown when it stopped, and nothing when nothing was', () => {
    expect(end({ foodRefs: ['f1'] }, 'Texto.', 'model_failed').reply.notices).toEqual([
      'incomplete',
    ]);
    expect(end({ foodRefs: ['f1'] }, '', null)).toMatchObject({
      reply: { kind: 'not_grounded', text: null },
      foods: [],
      refusal: 'empty',
    });
  });
});
