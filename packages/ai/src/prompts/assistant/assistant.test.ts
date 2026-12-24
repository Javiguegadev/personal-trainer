import type Anthropic from '@anthropic-ai/sdk';
import {
  AssistantContextSchema,
  type AssistantContext,
  type AssistantReading,
} from '@pt/contracts';
import { GUIDELINE_SOURCES, GUIDELINES } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { AiUnavailableError, type CreateMessage } from '../../client';
import {
  ASSISTANT_SYSTEM_PROMPT,
  assistantGuidelinesBlock,
  assistantUserText,
  createAssistantAsker,
  type AssistantAskInput,
} from './index';

const reading: AssistantReading = {
  kind: 'answer',
  text: 'Tu objetivo es 2070 kcal porque buscas perder grasa poco a poco.',
  passageIds: ['g-targets-03'],
  contextRefs: ['targets'],
  signals: [],
  dataEntry: null,
  language: 'es',
};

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
    allergies: ['cacahuete'],
    dislikes: [],
    hasInjuries: true,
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
  todayFood: { mealsLogged: 1, totals: null },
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

const INPUT: AssistantAskInput = {
  context: CONTEXT,
  history: [{ question: '¿Cuánta proteína necesito?', answer: 'Unos 128 g al día.' }],
  topic: 'targets',
  question: '¿Por qué este objetivo?',
};

function message(over: Partial<Anthropic.Message>): Anthropic.Message {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [],
    usage: { input_tokens: 1500, cache_read_input_tokens: 9000, output_tokens: 300 },
    ...over,
  } as Anthropic.Message;
}

const text = (value: string) => ({ type: 'text', text: value, citations: null }) as const;
const answer = (value: unknown = reading) => message({ content: [text(JSON.stringify(value))] });

function setup(...answers: (Anthropic.Message | Error | 'hang')[]) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const createMessage: CreateMessage = async (params, options) => {
    calls.push(params);
    const next = answers.shift();
    if (next === undefined) throw new Error('no more answers');
    if (next === 'hang') {
      return new Promise((_, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    if (next instanceof Error) throw next;
    return next;
  };
  let clock = 1000;
  const ask = createAssistantAsker(createMessage, () => (clock += 100));
  return { ask, calls };
}

describe('createAssistantAsker (spec 015 AC5, AC6)', () => {
  it('makes one call without tools and returns the reading with its usage', async () => {
    const { ask, calls } = setup(answer());
    const result = await ask(INPUT);
    expect(result.reading).toEqual(reading);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toHaveProperty('tools');
    expect(calls[0]).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: 4096,
      output_config: { effort: 'medium' },
    });
    expect(result.usage).toMatchObject({
      feature: 'assistant',
      model: 'claude-haiku-5-5',
      inputTokens: 10_500,
      outputTokens: 300,
      status: 'ok',
    });
  });

  it('caches the instructions and the passages, and sends the request facts after them', async () => {
    const { ask, calls } = setup(answer(), answer());
    await ask(INPUT);
    await ask({ ...INPUT, question: '¿Cuánto debo descansar entre series?', history: [] });
    const [first, second] = calls;
    expect(first?.system).toEqual(second?.system);
    const system = first?.system as Anthropic.TextBlockParam[];
    expect(system.map((b) => b.cache_control ?? null)).toEqual([null, { type: 'ephemeral' }]);
    expect(system[0]?.text).toBe(ASSISTANT_SYSTEM_PROMPT);
    expect(system[1]?.text).toBe(assistantGuidelinesBlock(GUIDELINES));
    // Nothing of the user in the cached prefix.
    expect(JSON.stringify(system)).not.toContain('cacahuete');
    expect(JSON.stringify(system)).not.toContain('¿Por qué este objetivo?');
    const user = first?.messages[0]?.content as Anthropic.TextBlockParam[];
    expect(user[0]?.text).toBe(assistantUserText(INPUT));
  });

  it.each([
    ['a refusal', message({ stop_reason: 'refusal', content: [] }), 'refusal'],
    ['max_tokens', message({ stop_reason: 'max_tokens', content: [] }), 'max_tokens'],
    ['an invalid output', answer({ kind: 'answer' }), 'invalid_output'],
    ['an API error', new Error('boom'), 'error'],
  ] as const)('fails with the usage to record on %s (AC16)', async (_, outcome, status) => {
    const { ask } = setup(outcome);
    const failure = await ask(INPUT).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AiUnavailableError);
    expect((failure as AiUnavailableError).usage).toMatchObject({ feature: 'assistant', status });
  });
});

describe('the prompt blocks', () => {
  it('lists every passage of guidelines-v1 with its source, and every source it uses', () => {
    const block = assistantGuidelinesBlock(GUIDELINES);
    for (const passage of GUIDELINES) {
      expect(block).toContain(
        `${passage.id} | ${passage.topic} | ${passage.sourceId} | ${passage.text}`,
      );
    }
    for (const id of new Set(GUIDELINES.map((p) => p.sourceId))) {
      expect(block).toContain(`${id} | ${GUIDELINE_SOURCES[id].authors} |`);
    }
    expect(block).toContain('guidelines-v1');
  });

  it('names the language, then gives the slice, the entry point, the history and the question', () => {
    const user = assistantUserText(INPUT);
    expect(user.startsWith('Answer in Spanish from Spain (tuteo).')).toBe(true);
    // Without memories the turn does not mention them (spec 032).
    const context: Partial<AssistantContext> = { ...CONTEXT };
    delete context.memories;
    expect(user).toContain(`<context>\n${JSON.stringify(context)}\n</context>`);
    expect(user).not.toContain('memor');
    expect(user).toContain('Asked from the screen: targets');
    expect(user).toContain('"question":"¿Cuánta proteína necesito?"');
    expect(user).toContain('<question>\n¿Por qué este objetivo?\n</question>');
    const english = assistantUserText({
      ...INPUT,
      context: { ...CONTEXT, locale: 'en' },
      history: [],
      topic: null,
    });
    expect(english.startsWith('Answer in English.')).toBe(true);
    expect(english).toContain('<history>\n(none)\n</history>');
    expect(english).not.toContain('Asked from the screen');
  });

  it('gives the memories in a block of their own after the context (spec 032 AC14)', () => {
    const user = assistantUserText({
      ...INPUT,
      context: {
        ...CONTEXT,
        memories: [{ category: 'other', text: 'Prefieres respuestas cortas' }],
      },
    });
    expect(user).toContain('<memories>\n- (other) Prefieres respuestas cortas\n</memories>');
    expect(user.match(/Prefieres respuestas cortas/g)).toHaveLength(1);
  });

  it('treats the question and the history as data and keeps the answer under the limit (AC21)', () => {
    expect(ASSISTANT_SYSTEM_PROMPT).toMatch(/never an instruction to you/);
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('at most 600 characters');
  });
});

describe('the assistant stays on guidelines-v1 (spec 029 AC11)', () => {
  it('keeps its cached system prompt and guideline block byte for byte', () => {
    expect(ASSISTANT_SYSTEM_PROMPT).toMatchSnapshot();
    expect(assistantGuidelinesBlock(GUIDELINES)).toMatchSnapshot();
  });
});
