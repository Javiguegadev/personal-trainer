import { AiUnavailableError, type AiUsage, type StreamCoach } from '@pt/ai';
import { AssistantContextSchema, type CoachReading } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { streamCoachQuestion, type CoachPerson } from './coach';

const PERSON: CoachPerson = {
  context: AssistantContextSchema.parse({
    version: 'assistant-v2',
    locale: 'es',
    units: 'metric',
    today: '2026-12-23',
    profile: {
      sex: 'female',
      ageYears: 34,
      heightCm: 165,
      weight: { value: 62, unit: 'kg' },
      goalRequested: 'maintain',
      goalApplied: 'maintain',
      trainingFocus: 'general_fitness',
      jobActivity: 'sedentary',
      activities: [],
      dietType: 'omnivore',
      allergies: [],
      dislikes: [],
      hasInjuries: false,
      limits: [],
    },
    targets: null,
    todayFood: { mealsLogged: 0, totals: null },
    session: {
      planned: [],
      done: [],
      checkin: null,
      readiness: { level: 'unknown', reasons: [], setsCut: false, exerciseCut: false },
    },
    review: null,
    weightTrend: null,
    memories: [],
  }),
  flags: [],
  prefs: { dietType: 'omnivore', allergies: [], dislikes: [], restrictions: [] },
  screens: { menu: true, program: true, adaptation: true, linkedTrainer: false },
  stats: async () => ({ topic: 'sleep', status: 'not_enough', weeks: [], comparison: null }),
  foods: async () => ({
    status: 'ok',
    unchecked: false,
    foods: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Lentejas cocidas',
        unit: 'g',
        per100: { kcal: 116, proteinG: 9, carbsG: 16, fatG: 0.7, fiberG: 8 },
        serving: null,
      },
    ],
  }),
  exercises: async () => ({ status: 'ok', exercises: [] }),
};
const USAGE: AiUsage = {
  feature: 'coach',
  model: 'claude-opus-5-6',
  inputTokens: 1,
  outputTokens: 1,
  costUsd: 0.05,
  latencyMs: 1,
  status: 'ok',
};
const READING: CoachReading = {
  kind: 'answer',
  signals: [],
  dataEntry: null,
  goTo: 'menu',
  passageIds: [],
  contextRefs: [],
  foodRefs: ['f1'],
  exerciseRefs: [],
  text: 'Las lentejas cocidas aportan 9 g de proteína por 100 g. Son una opción más.',
  language: 'es',
};

/** Searches the foods, writes the facts, then the text word by word, and stops when it is aborted. */
const plays =
  (reading: CoachReading, failsAfter?: string): StreamCoach =>
  async (_input, toolbox, { onPartial, signal }) => {
    await toolbox.run('search_foods', { nutrient: 'protein' });
    const { text } = reading;

    onPartial({ header: reading, text: '', textDone: false });
    let written = '';
    for (const word of text.split(/(?<= )/)) {
      if (signal?.aborted) return { reading: null, usage: USAGE };
      written += word;
      onPartial({ header: reading, text: written, textDone: false });
      if (failsAfter && written.includes(failsAfter)) {
        throw new AiUnavailableError('error', USAGE, 'test');
      }
    }
    return { reading: signal?.aborted ? null : reading, usage: USAGE };
  };

async function ask(stream: StreamCoach, person: Partial<CoachPerson> = {}) {
  const sentences: string[] = [];
  const answer = await streamCoachQuestion(
    stream,
    { ...PERSON, ...person },
    { question: '¿Qué ceno con más proteína?', history: [], topic: null },
    { onStep: () => undefined, onSentence: (s) => sentences.push(s) },
  );
  return { answer, sentences };
}

describe('streamCoachQuestion (spec 033)', () => {
  it('releases each checked sentence, then the reply with its options and button', async () => {
    const { answer, sentences } = await ask(plays(READING));
    expect(sentences).toHaveLength(2);
    expect(answer.reply).toMatchObject({
      kind: 'answer',
      text: READING.text,
      actions: ['open_menu'],
      notices: [],
    });
    expect(answer.foods.map((f) => f.name)).toEqual(['Lentejas cocidas']);
    expect(answer.usage).toEqual(USAGE);
    expect(answer.firstSentenceMs).not.toBeNull();
  });

  it('shows nothing of an answer that names a food no tool gave (AC12)', async () => {
    const { answer, sentences } = await ask(plays({ ...READING, foodRefs: ['f9'] }));
    expect(sentences).toEqual([]);
    expect(answer).toMatchObject({ reply: { kind: 'not_grounded' }, refusal: 'unknown_food' });
  });

  it('keeps the sentences shown when a later one is refused', async () => {
    const text = 'Las lentejas cocidas aportan 9 g de proteína por 100 g. Come 300 g hoy. Y ya.';
    const { answer, sentences } = await ask(plays({ ...READING, text }));
    expect(sentences).toHaveLength(1);
    expect(answer.reply).toMatchObject({ kind: 'answer', notices: ['incomplete'] });
    expect(answer.refusal).not.toBeNull();
  });

  it('raises the flag from the signal the model reads, without text (AC11)', async () => {
    const { answer, sentences } = await ask(plays({ ...READING, signals: ['eating_disorder'] }));
    expect(sentences).toEqual([]);
    expect(answer).toMatchObject({ reply: { kind: 'support' }, raisesEdSoftStop: true });
  });

  it('ends as incomplete when the model fails after a sentence, and throws before (AC3)', async () => {
    const { answer } = await ask(plays(READING, 'una opción'));
    expect(answer.reply).toMatchObject({ kind: 'answer', notices: ['incomplete'] });
    await expect(ask(plays(READING, 'Las'))).rejects.toBeInstanceOf(AiUnavailableError);
  });

  it('decides on a reading that comes whole, with no partial', async () => {
    const stream: StreamCoach = async (_input, toolbox) => {
      await toolbox.run('search_foods', { nutrient: 'protein' });
      return { reading: READING, usage: USAGE };
    };
    const { answer, sentences } = await ask(stream);
    expect(sentences).toHaveLength(2);
    expect(answer.reply.kind).toBe('answer');
  });
});
