import type Anthropic from '@anthropic-ai/sdk';
import { AssistantContextSchema, type AssistantReading } from '@pt/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiUnavailableError, type CreateMessage, type StreamMessage } from '../../client';
import { createAssistantAsker, type AssistantAskInput } from './index';
import type { PartialAssistantReading } from './partial';
import { createAssistantStreamer } from './stream';

const reading: AssistantReading = {
  kind: 'answer',
  signals: [],
  dataEntry: null,
  passageIds: ['g-protein-01'],
  contextRefs: ['targets'],
  text: 'Tu objetivo usa 1,8 g/kg. Según la ISSN está bien.',
  language: 'es',
};

const INPUT: AssistantAskInput = {
  context: AssistantContextSchema.parse({
    version: 'assistant-v2',
    locale: 'es',
    units: 'metric',
    today: '2026-12-02',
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
  history: [],
  topic: null,
  question: '¿Cuánta proteína necesito?',
};

function message(json: string, over: Partial<Anthropic.Message> = {}): Anthropic.Message {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [{ type: 'text', text: json, citations: null }],
    usage: { input_tokens: 1500, cache_read_input_tokens: 9000, output_tokens: 300 },
    ...over,
  } as Anthropic.Message;
}

/** A streamed answer: the JSON in chunks of `size`, then the final message (or a failure). */
function fakeStream(
  json: string,
  options: { size?: number; final?: Anthropic.Message | Error | 'hang' } = {},
) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const stream: StreamMessage = async (params, { signal, onText }) => {
    calls.push(params);
    const size = options.size ?? 10;
    for (let end = size; end < json.length + size; end += size) {
      if (signal?.aborted) {
        // The SDK resolves with the snapshot so far: its usage counts what was written.
        return message(json.slice(0, end), {
          stop_reason: null,
          usage: { input_tokens: 1500, output_tokens: 40 } as Anthropic.Usage,
        });
      }
      onText(json.slice(0, Math.min(end, json.length)));
      await Promise.resolve();
    }
    const final = options.final ?? message(json);
    if (final === 'hang') {
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () =>
          resolve(
            message(json, {
              stop_reason: null,
              usage: { input_tokens: 1500, output_tokens: 90 } as Anthropic.Usage,
            }),
          ),
        );
      });
    }
    if (final instanceof Error) throw final;
    return final;
  };
  return { stream, calls };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createAssistantStreamer (spec 019 AC2, AC5)', () => {
  it('reports the reading as it is written and returns it with its usage', async () => {
    const { stream } = fakeStream(JSON.stringify(reading));
    const partials: PartialAssistantReading[] = [];
    const result = await createAssistantStreamer(stream)(INPUT, {
      onPartial: (p) => partials.push(p),
    });
    expect(result.reading).toEqual(reading);
    expect(result.usage).toMatchObject({
      feature: 'assistant',
      inputTokens: 10_500,
      outputTokens: 300,
      status: 'ok',
    });
    expect(partials.at(0)?.header).toBeNull();
    expect(partials.at(-1)).toEqual({
      header: {
        kind: 'answer',
        signals: [],
        dataEntry: null,
        passageIds: ['g-protein-01'],
        contextRefs: ['targets'],
      },
      text: reading.text,
      textDone: true,
    });
  });

  it('sends the same request as the JSON call, so both share the cached prefix', async () => {
    const { stream, calls } = fakeStream(JSON.stringify(reading));
    await createAssistantStreamer(stream)(INPUT, { onPartial: () => undefined });
    const asked: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const createMessage: CreateMessage = async (params) => {
      asked.push(params);
      return message(JSON.stringify(reading));
    };
    await createAssistantAsker(createMessage)(INPUT);
    const strip = ({ output_config, ...rest }: Anthropic.MessageCreateParamsNonStreaming) => ({
      ...rest,
      effort: output_config?.effort,
    });
    expect(strip(calls[0]!)).toEqual(strip(asked[0]!));
  });

  it('keeps the thinking by default and disables it on both calls for `off` (AC14)', async () => {
    const asked: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const createMessage: CreateMessage = async (params) => {
      asked.push(params);
      return message(JSON.stringify(reading));
    };
    const streamed = fakeStream(JSON.stringify(reading));
    await createAssistantStreamer(streamed.stream)(INPUT, { onPartial: () => undefined });
    await createAssistantAsker(createMessage)(INPUT);
    expect(streamed.calls[0]).not.toHaveProperty('thinking');
    expect(asked[0]).not.toHaveProperty('thinking');

    const off = { ...INPUT, thinking: 'off' as const };
    await createAssistantStreamer(streamed.stream)(off, { onPartial: () => undefined });
    await createAssistantAsker(createMessage)(off);
    expect(streamed.calls[1]?.thinking).toEqual({ type: 'disabled' });
    expect(asked[1]?.thinking).toEqual({ type: 'disabled' });
    // Nothing else changes: the same effort, prompt and cached prefix (the data sent, not the
    // format's parse function, which is a new one for each call).
    const sent = (params: Anthropic.MessageCreateParamsNonStreaming) =>
      JSON.parse(JSON.stringify({ ...params, thinking: undefined })) as unknown;
    expect(sent(streamed.calls[1]!)).toEqual(sent(streamed.calls[0]!));
    expect(sent(asked[1]!)).toEqual(sent(asked[0]!));
  });

  it('stops when the caller has what it needs, and still returns the usage', async () => {
    const { stream } = fakeStream(JSON.stringify(reading), { size: 5 });
    const controller = new AbortController();
    const result = await createAssistantStreamer(stream)(INPUT, {
      signal: controller.signal,
      onPartial: (p) => {
        if (p.header) controller.abort();
      },
    });
    expect(result.reading).toBeNull();
    expect(result.usage).toMatchObject({ inputTokens: 1500, outputTokens: 40, status: 'ok' });
  });

  it('fails as AI unavailable on a time-out, an API error, max_tokens or a bad output', async () => {
    vi.useFakeTimers();
    const hanging = fakeStream(JSON.stringify(reading), { final: 'hang' });
    const pending = createAssistantStreamer(hanging.stream)(INPUT, { onPartial: () => undefined });
    const expectation = expect(pending).rejects.toMatchObject({
      status: 'error',
      usage: { outputTokens: 90, status: 'error' },
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await expectation;
    vi.useRealTimers();

    const cases: [ReturnType<typeof fakeStream>, string][] = [
      [fakeStream(JSON.stringify(reading), { final: new Error('500') }), 'error'],
      [
        fakeStream(JSON.stringify(reading), {
          final: message(JSON.stringify(reading), { stop_reason: 'max_tokens' }),
        }),
        'max_tokens',
      ],
      [fakeStream('{"kind":"chat"}', { final: message('{"kind":"chat"}') }), 'invalid_output'],
    ];
    for (const [fake, status] of cases) {
      const run = createAssistantStreamer(fake.stream)(INPUT, { onPartial: () => undefined });
      await expect(run).rejects.toBeInstanceOf(AiUnavailableError);
      await expect(run).rejects.toMatchObject({ status });
    }
  });
});
