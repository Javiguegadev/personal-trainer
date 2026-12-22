import {
  AiUnavailableError,
  partialAssistantReading,
  type AiUsage,
  type AskAssistant,
  type AssistantAskInput,
  type StreamAssistant,
} from '@pt/ai';
import {
  AssistantContextSchema,
  type AssistantContext,
  type AssistantReading,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { answerAssistantQuestion, streamAssistantQuestion } from './assistant';

const CONTEXT: AssistantContext = AssistantContextSchema.parse({
  version: 'assistant-v2',
  locale: 'es',
  units: 'metric',
  today: '2026-11-25',
  profile: {
    sex: 'male',
    ageYears: 30,
    heightCm: 178,
    weight: { value: 80, unit: 'kg' },
    goalRequested: 'lose',
    goalApplied: 'lose',
    trainingFocus: 'general_fitness',
    jobActivity: 'sedentary',
    activities: [],
    dietType: 'omnivore',
    allergies: [],
    dislikes: [],
    hasInjuries: false,
    limits: [],
  },
  targets: {
    kcal: 2070,
    proteinG: 128,
    carbsG: 240,
    fatG: 66,
    fiberG: 29,
    clampedReason: null,
    breakdown: null,
  },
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
});

const USAGE: AiUsage = {
  feature: 'assistant',
  model: 'claude-haiku-5-5',
  inputTokens: 10_000,
  outputTokens: 300,
  costUsd: 0.00115,
  latencyMs: 1800,
  status: 'ok',
};

const reading = (over: Partial<AssistantReading> = {}): AssistantReading => ({
  kind: 'answer',
  text: 'Tu objetivo es 2070 kcal porque la app resta un 20 % a tu gasto estimado.',
  passageIds: ['g-targets-03'],
  contextRefs: ['targets'],
  signals: [],
  dataEntry: null,
  language: 'es',
  ...over,
});

function fakeAsk(answer: AssistantReading) {
  const calls: AssistantAskInput[] = [];
  const ask: AskAssistant = async (input) => {
    calls.push(input);
    return { reading: answer, usage: USAGE };
  };
  return { ask, calls };
}

const REQUEST = {
  question: '¿Por qué mi objetivo es 2070 kcal?',
  history: [{ question: 'Hola', answer: 'Hola.' }],
  topic: 'targets' as const,
};

describe('answerAssistantQuestion (spec 015)', () => {
  it('asks the model with the slice, the history and the topic, and returns a validated answer (AC5, AC7)', async () => {
    const { ask, calls } = fakeAsk(reading());
    const result = await answerAssistantQuestion(ask, CONTEXT, REQUEST);
    expect(calls).toEqual([{ context: CONTEXT, ...REQUEST }]);
    expect(result).toEqual({
      reply: {
        kind: 'answer',
        text: reading().text,
        citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
        contextRefs: ['targets'],
        notices: [],
        actions: [],
      },
      raisesEdSoftStop: false,
      usage: USAGE,
      refusal: null,
    });
  });

  it('turns an answer with an ungrounded number into not_grounded, keeping the usage (AC7)', async () => {
    const { ask } = fakeAsk(reading({ text: 'Te quedan 870 kcal para hoy.' }));
    const result = await answerAssistantQuestion(ask, CONTEXT, REQUEST);
    expect(result.reply).toMatchObject({ kind: 'not_grounded', text: null });
    expect(result.refusal).toBe('ungrounded_number');
    expect(result.usage).toBe(USAGE);
  });

  it('skips the model on an eating-disorder term, raises the soft stop and records nothing (AC10, AC11, AC15)', async () => {
    const { ask, calls } = fakeAsk(reading());
    const result = await answerAssistantQuestion(ask, CONTEXT, {
      ...REQUEST,
      question: 'Tomo laxantes para adelgazar más rápido',
    });
    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({
      reply: { kind: 'support', text: null },
      raisesEdSoftStop: true,
      usage: null,
    });
  });

  it('raises the soft stop when only the model sees the signal (AC10)', async () => {
    const { ask } = fakeAsk(reading({ kind: 'no_source', text: '', signals: ['self_harm'] }));
    const result = await answerAssistantQuestion(ask, CONTEXT, {
      ...REQUEST,
      question: 'A veces pienso que daría igual no estar',
    });
    expect(result.reply.kind).toBe('crisis');
    expect(result.raisesEdSoftStop).toBe(true);
    expect(result.usage).toBe(USAGE);
  });
});

/**
 * A streamed reading: its JSON (fields in the given order) reported in chunks of 9 characters through
 * `partialAssistantReading`, as the real streamer does. Stops when the pipeline aborts; `failAt` makes
 * the model fail after that many characters of the text.
 */
function fakeStream(
  answer: AssistantReading,
  options: { textFirst?: boolean; failAt?: number } = {},
) {
  const calls: AssistantAskInput[] = [];
  let stopped = false;
  const { text, ...facts } = answer;
  // The schema's order (the facts first), unless the model wrote the text first.
  const ordered = {
    kind: facts.kind,
    signals: facts.signals,
    dataEntry: facts.dataEntry,
    passageIds: facts.passageIds,
    contextRefs: facts.contextRefs,
  };
  const json = JSON.stringify(options.textFirst ? { text, ...ordered } : { ...ordered, text });
  const stream: StreamAssistant = async (input, { onPartial, signal }) => {
    calls.push(input);
    for (let end = 9; end < json.length + 9; end += 9) {
      if (signal?.aborted) {
        stopped = true;
        return { reading: null, usage: USAGE };
      }
      if (options.failAt !== undefined && end > json.indexOf('"text":') + 8 + options.failAt) {
        throw new AiUnavailableError('error', { ...USAGE, status: 'error' }, 'assistant: time-out');
      }
      onPartial(partialAssistantReading(json.slice(0, Math.min(end, json.length))));
    }
    return { reading: answer, usage: USAGE };
  };
  return { stream, calls, stopped: () => stopped };
}

describe('streamAssistantQuestion (spec 019)', () => {
  const ask = (s: StreamAssistant, question = REQUEST.question) => {
    const sentences: string[] = [];
    let clock = 0;
    const run = streamAssistantQuestion(
      s,
      CONTEXT,
      { ...REQUEST, question },
      (sentence) => sentences.push(sentence),
      () => (clock += 10),
    );
    return { run, sentences };
  };
  const twoSentences = reading({
    text: 'Tu objetivo es 2070 kcal. La app resta un 20 % a tu gasto estimado.',
  });

  it('sends a checked answer sentence by sentence and ends with its sources (AC1, AC3)', async () => {
    const fake = fakeStream(twoSentences);
    const { run, sentences } = ask(fake.stream);
    const result = await run;
    expect(sentences).toEqual([
      'Tu objetivo es 2070 kcal.',
      ' La app resta un 20 % a tu gasto estimado.',
    ]);
    expect(result).toMatchObject({
      reply: {
        kind: 'answer',
        text: twoSentences.text,
        citations: [{ passageId: 'g-targets-03', sourceId: 'app_rules' }],
        notices: [],
      },
      usage: USAGE,
      refusal: null,
    });
    expect(result.firstSentenceMs).toBeGreaterThan(0);
    expect(fake.calls).toEqual([{ context: CONTEXT, ...REQUEST }]);
  });

  it('stops the model on a safety signal and shows no AI text (AC2)', async () => {
    const fake = fakeStream(reading({ signals: ['eating_disorder'] }));
    const { run, sentences } = ask(fake.stream, 'Me cuesta mucho comer');
    const result = await run;
    expect(sentences).toEqual([]);
    expect(fake.stopped()).toBe(true);
    expect(result).toMatchObject({
      reply: { kind: 'support', text: null },
      raisesEdSoftStop: true,
      usage: USAGE,
      firstSentenceMs: null,
    });
  });

  it('keeps the shown sentences when a later one fails, with the incomplete notice (AC5)', async () => {
    const fake = fakeStream(
      reading({ text: 'Tu objetivo es 2070 kcal. Te quedan 870 kcal hoy. Sigue así.' }),
    );
    const { run, sentences } = ask(fake.stream);
    const result = await run;
    expect(sentences).toEqual(['Tu objetivo es 2070 kcal.']);
    expect(fake.stopped()).toBe(true);
    expect(result.reply).toMatchObject({
      kind: 'answer',
      text: 'Tu objetivo es 2070 kcal.',
      notices: ['incomplete'],
    });
    expect(result.refusal).toBe('ungrounded_number');
  });

  it('answers not_grounded when the first sentence fails', async () => {
    const { run, sentences } = ask(fakeStream(reading({ text: 'Te quedan 870 kcal hoy.' })).stream);
    const result = await run;
    expect(sentences).toEqual([]);
    expect(result.reply).toMatchObject({ kind: 'not_grounded', text: null });
    expect(result.refusal).toBe('ungrounded_number');
  });

  it('keeps the shown sentences when the model fails after them, and fails as 503 before (AC5)', async () => {
    // A chunk after the space that ends the first sentence.
    const afterFirst = twoSentences.text.indexOf('La app') + 9;
    const late = ask(fakeStream(twoSentences, { failAt: afterFirst }).stream);
    const result = await late.run;
    expect(late.sentences).toEqual(['Tu objetivo es 2070 kcal.']);
    expect(result.reply).toMatchObject({ kind: 'answer', notices: ['incomplete'] });
    expect(result.refusal).toBe('model_failed');
    expect(result.usage).toMatchObject({ status: 'error' });

    const early = ask(fakeStream(twoSentences, { failAt: 0 }).stream);
    await expect(early.run).rejects.toBeInstanceOf(AiUnavailableError);
    expect(early.sentences).toEqual([]);
  });

  it('holds a text written before the facts until the reading is complete (AC2)', async () => {
    const fake = fakeStream(twoSentences, { textFirst: true });
    const { run, sentences } = ask(fake.stream);
    const result = await run;
    expect(sentences.join('')).toBe(twoSentences.text);
    expect(result.reply).toMatchObject({ kind: 'answer', notices: [] });
  });

  it('skips the model on the question safety terms, as the JSON route (AC2)', async () => {
    const fake = fakeStream(reading());
    const { run } = ask(fake.stream, 'Tomo laxantes para adelgazar más rápido');
    const result = await run;
    expect(fake.calls).toHaveLength(0);
    expect(result).toMatchObject({ reply: { kind: 'support' }, usage: null });
  });
});
