import {
  TrainingAdaptationAiResultSchema,
  TrainingAdaptationAiSliceSchema,
  type TrainingAdaptation,
  type TrainingAdaptationAiOutput,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { adaptationSlice, adaptationTextsFromAi, weightText, withAiResult } from './adaptation-ai';
import type { ProgramCatalogEntry } from './injury';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entry = (n: number, over: Partial<ProgramCatalogEntry> = {}): ProgramCatalogEntry => ({
  id: uuid(n),
  key: `ex-${n}`,
  origin: 'catalog',
  nameEs: `Ejercicio ${'ABCDEFG'[n]}`,
  nameEn: `Exercise ${'ABCDEFG'[n]}`,
  tracking: 'weight_reps',
  category: 'strength',
  primaryMuscles: ['chest'],
  secondaryMuscles: [],
  equipment: ['barbell'],
  loadAreas: [],
  ...over,
});
const CATALOG = [
  entry(1),
  entry(2),
  entry(3),
  entry(4),
  entry(5, { origin: 'user', key: null, nameEs: 'El press de Marta', nameEn: 'El press de Marta' }),
];
const candidate = (n: number) => ({ exerciseId: uuid(n), label: `Ejercicio ${'ABCDEFG'[n]}` });
const adaptation = {
  weekStart: '2026-12-14',
  status: 'proposed',
  texts: null,
  changes: [
    {
      kind: 'raise_weight',
      id: uuid(1),
      label: 'Ejercicio B',
      sessions: 2,
      range: { min: 8, max: 12 },
      fromKg: 60,
      toKg: 62.5,
      reps: 8,
    },
    {
      kind: 'swap',
      id: uuid(2),
      label: 'Ejercicio C',
      sessions: 7,
      candidates: [candidate(3), candidate(4)],
      to: null,
    },
    {
      kind: 'raise_reps',
      id: uuid(5),
      label: 'El press de Marta',
      sessions: 2,
      from: { min: 8, max: 12 },
      to: { min: 10, max: 14 },
    },
  ],
  inputs: {
    sessionsDone: 6,
    sessionsExpected: 9,
    meanRpe: 7.5,
    tiredDays: 1,
    tiredSigns: [],
  },
} satisfies Pick<TrainingAdaptation, 'weekStart' | 'status' | 'texts' | 'changes' | 'inputs'>;
const profile = {
  goal: 'gain',
  trainingFocus: 'strength',
  trainingExperience: 'intermediate',
  birthDate: '1990-05-05',
  units: 'metric',
  safetyFlags: [],
} as Parameters<typeof adaptationSlice>[0]['profile'];
const slice = (over: Partial<Parameters<typeof adaptationSlice>[0]> = {}) =>
  adaptationSlice({
    profile,
    adaptation,
    catalog: CATALOG,
    locale: 'es',
    today: '2026-12-21',
    ...over,
  });

const answer = (over: Partial<TrainingAdaptationAiOutput> = {}): TrainingAdaptationAiOutput => ({
  summary:
    'Has completado el rango en 2 sesiones, así que sube la carga de 60 a 62,5 kg [g-resistance-05].',
  cited: [],
  reasons: [
    { ref: 1, text: 'Has llegado a 12 repeticiones en 2 sesiones: toca subir 2,5 kg.' },
    { ref: 2, text: 'Llevas 7 sesiones igual: un ejercicio parecido da un estímulo nuevo.' },
    { ref: 3, text: 'El siguiente salto de carga es grande: antes, 2 repeticiones más.' },
  ],
  swaps: [{ ref: 2, key: 'ex-4' }],
  ...over,
});
const check = (output: TrainingAdaptationAiOutput) =>
  adaptationTextsFromAi(output, { adaptation, slice: slice(), catalog: CATALOG, flags: [] });

describe('adaptationSlice (spec 031 AC18)', () => {
  it('has only the keys of the Assumptions, and no name typed by the user', () => {
    const s = slice();
    expect(TrainingAdaptationAiSliceSchema.parse(s)).toEqual(s);
    expect(Object.keys(s).sort()).toEqual([
      'ageBand',
      'changes',
      'experience',
      'focus',
      'goal',
      'locale',
      'meanRpe',
      'memories',
      'tiredDays',
      'tiredSigns',
    ]);
    expect(s.changes[2]!.exercise).toBeNull();
    expect(JSON.stringify(s)).not.toMatch(/Marta|1990|0000-4000/);
  });

  it("writes the weights in the user's unit and language", () => {
    expect(slice().changes[0]).toMatchObject({ from: '60 kg x 8-12 reps', to: '62,5 kg x 8 reps' });
    expect(slice({ locale: 'en' }).changes[0]!.to).toBe('62.5 kg x 8 reps');
    expect(weightText(61.23, 'imperial', 'en')).toBe('135 lb');
  });

  it('takes only the training memories', () => {
    const memories = [
      { category: 'training' as const, text: 'Prefiere mancuernas' },
      { category: 'food' as const, text: 'No le gusta el pescado' },
    ];
    expect(slice({ memories }).memories).toEqual([memories[0]]);
  });
});

describe('adaptationTextsFromAi (AC7, AC8, AC9)', () => {
  it('keeps the texts that pass and the pick', () => {
    const result = check(answer());
    expect(TrainingAdaptationAiResultSchema.parse(result)).toEqual(result);
    expect(result.dropped).toBe(0);
    expect(result.texts.summary).toMatchObject({ cited: ['g-resistance-05'] });
    expect(result.texts.summary!.text).not.toContain('[');
    expect(result.texts.reasons.map((r) => r.changeId)).toEqual([uuid(1), uuid(2), uuid(5)]);
    expect(result.picks).toEqual([{ changeId: uuid(2), to: candidate(4) }]);
  });

  it('drops a number outside the facts, a promise and an unknown passage', () => {
    const reason = (text: string) =>
      check(answer({ reasons: [{ ref: 1, text }] })).texts.reasons.length;
    expect(reason('Sube a 65 kg en la próxima sesión.')).toBe(0);
    expect(reason('Te garantizo que ganarás fuerza.')).toBe(0);
    expect(reason('Así quemarás más grasa.')).toBe(0);
    expect(reason('Has cumplido dos sesiones.')).toBe(0);
    expect(reason('Buen momento para subir el peso de la barra.')).toBe(1);
    expect(check(answer({ summary: 'Sigue así [g-nope-01].' })).texts.summary).toBeNull();
    expect(check(answer({ summary: 'Haz 5 series más.' })).texts.summary).toBeNull();
  });

  /** Whether a reason of the first change shows. */
  const shown = (text: string) =>
    check(answer({ reasons: [{ ref: 1, text }] })).texts.reasons.length === 1;

  it.each([
    'Conviene bajar un poco la carga para completar el rango.',
    'Puedes bajar la carga y completar el rango.',
    'You can lower the load to finish the range.',
    'En tu peso muerto has llegado a 12 repeticiones.',
    'Toca subir de peso en el press.',
    'Sin cambios en varias semanas.',
    'No change in recent weeks.',
    'Quédate lejos del fallo.',
    'Se cambia por otro ejercicio de pecho.',
    'It changes to another exercise for the chest.',
  ])('shows the usual words about a load: %s', (text) => {
    expect(shown(text)).toBe(true);
  });

  it.each([
    'Añade 1 serie más a cada ejercicio.',
    'Haz 2 series más.',
    'Do 2 more sets.',
    'Entrena un día más.',
    'Suma otro ejercicio de pecho.',
    'Con otro ejercicio de pecho avanzarás.',
    'Apuesta por otra serie.',
    'Add another exercise.',
    'Llega al fallo en cada serie.',
    'Take every set to failure.',
    'Te ayudará a bajar kilos.',
    'It helps you drop pounds.',
    'Protege tus articulaciones.',
    'Good for your joints.',
    'Estás sobreentrenado.',
    'Así ganarás fuerza.',
    'You will get stronger.',
    "You'll see results.",
    'Puedes reducir la comida.',
  ])('never shows more volume, failure, health, results or food: %s', (text) => {
    expect(shown(text)).toBe(false);
  });

  it('reads a number word in the name of an exercise as part of the name', () => {
    const catalog = CATALOG.map((e) =>
      e.id === uuid(1) ? { ...e, nameEs: 'Remo con dos mancuernas' } : e,
    );
    const say = (text: string) =>
      adaptationTextsFromAi(answer({ reasons: [{ ref: 1, text }] }), {
        adaptation,
        slice: slice({ catalog }),
        catalog,
        flags: [],
      }).texts.reasons.length;
    expect(say('En Remo con dos mancuernas has completado el rango.')).toBe(1);
    expect(say('En Remo con dos mancuernas llevas dos sesiones.')).toBe(0);
  });

  it('drops a pick outside the candidates, with its reason', () => {
    for (const key of ['ex-1', 'nope', null]) {
      const result = check(answer({ swaps: [{ ref: 2, key }] }));
      expect(result.picks).toEqual([]);
      expect(result.texts.reasons.map((r) => r.changeId)).toEqual([uuid(1), uuid(5)]);
    }
  });

  it('never picks the same exercise twice', () => {
    const swap = adaptation.changes[1]!;
    const two = { ...adaptation, changes: [swap, { ...swap, id: uuid(1) }] };
    const result = adaptationTextsFromAi(
      answer({
        swaps: [
          { ref: 1, key: 'ex-4' },
          { ref: 2, key: 'ex-4' },
        ],
      }),
      { adaptation: two, slice: slice({ adaptation: two }), catalog: CATALOG, flags: [] },
    );
    expect(result.picks).toHaveLength(1);
  });

  it('writes the result on an open proposal only', () => {
    const result = check(answer());
    const open: Pick<TrainingAdaptation, 'status' | 'changes' | 'texts'> = adaptation;
    expect(withAiResult(open, result).changes[1]).toMatchObject({ to: candidate(4) });
    expect(withAiResult(open, result).texts).toEqual(result.texts);
    const decided = { ...open, status: 'accepted' as const };
    expect(withAiResult(decided, result)).toBe(decided);
  });
});

describe('the lighter week in words', () => {
  const deload = { ...adaptation, changes: [{ kind: 'deload' as const, id: 'deload' as const }] };
  it('may say its 7 days, one set less and 10 %', () => {
    const say = (text: string) =>
      adaptationTextsFromAi(answer({ summary: text, reasons: [{ ref: 1, text }], swaps: [] }), {
        adaptation: deload,
        slice: slice({ adaptation: deload }),
        catalog: CATALOG,
        flags: [],
      }).texts;
    const ok = say('Durante 7 días, 1 serie menos y un 10 % menos de carga para recuperar.');
    expect(ok.reasons).toHaveLength(1);
    expect(ok.summary).not.toBeNull();
    const sets = say('1 serie menos en los ejercicios con 3 o más y un 10 % menos de carga.');
    expect(sets.reasons).toHaveLength(1);
    expect(sets.summary).not.toBeNull();
    expect(say('Durante 14 días, menos carga.').reasons).toEqual([]);
    // The facts of the week that led to it
    expect(say('El esfuerzo medio fue de 7,5 sobre 10.').reasons).toHaveLength(1);
    expect(say('El esfuerzo medio fue de 9 sobre 10.').reasons).toEqual([]);
  });
});
