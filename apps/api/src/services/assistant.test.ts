import type { AiUsage, AskAssistant, AssistantAskInput } from '@pt/ai';
import {
  AssistantContextSchema,
  type AssistantContext,
  type AssistantReading,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { answerAssistantQuestion } from './assistant';

const CONTEXT: AssistantContext = AssistantContextSchema.parse({
  version: 'assistant-v1',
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
