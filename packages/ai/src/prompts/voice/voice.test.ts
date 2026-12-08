import type Anthropic from '@anthropic-ai/sdk';
import type { VoiceReading } from '@pt/contracts';
import { describe, expect, it, vi } from 'vitest';
import { AiUnavailableError, type CreateMessage } from '../../client';
import {
  VOICE_SYSTEM_PROMPT,
  VOICE_TOOLS,
  createVoiceCommandReader,
  handleVoiceTool,
  voiceDayLines,
  voiceUserText,
  type VoiceCommandInput,
  type VoiceToolHandlers,
} from './index';

const reading: VoiceReading = {
  kind: 'operations',
  screen: null,
  unclearReason: null,
  painMentioned: false,
  signals: [],
  operations: [
    {
      op: 'log_meal',
      mention: 'dos huevos',
      dayOffset: null,
      mealType: 'breakfast',
      foods: [
        {
          mention: 'dos huevos',
          foodRef: 'f1',
          servingRef: 'f1s1',
          servings: 2,
          grams: null,
          quantityAssumed: false,
        },
      ],
    },
  ],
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
    usage: { input_tokens: 300, cache_read_input_tokens: 4000, output_tokens: 200 },
    ...over,
  } as Anthropic.Message;
}

const text = (value: string) => ({ type: 'text', text: value, citations: null }) as const;
const toolUse = (id: string, name: string, input: unknown) =>
  ({ type: 'tool_use', id, name, input, caller: { type: 'direct' } }) as Anthropic.ToolUseBlock;
const toolTurn = (...blocks: Anthropic.ToolUseBlock[]) =>
  message({ stop_reason: 'tool_use', content: blocks });
/** The reading comes as the input of the `answer` tool (D33). */
const answer = (value: unknown = reading) => toolTurn(toolUse('ta', 'answer', value));

const INPUT: VoiceCommandInput = {
  text: 'he desayunado dos huevos',
  today: '2026-12-03',
  localTime: '09:15',
  locale: 'es',
};

function handlers(): VoiceToolHandlers {
  return {
    searchFoods: vi.fn(async () => '{"results":[]}'),
    searchExercises: vi.fn(async () => '{"results":[]}'),
    findLoggedItems: vi.fn(async () => '{"items":[]}'),
    findPlannedItems: vi.fn(async () => '{"items":[]}'),
    getRoutine: vi.fn(async () => '{"sessions":[]}'),
    getWeek: vi.fn(async () => '{"activities":[]}'),
  };
}

function setup(...answers: (Anthropic.Message | Error)[]) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const createMessage: CreateMessage = async (params) => {
    // The loop appends to its messages: keep each call as it was sent.
    calls.push(JSON.parse(JSON.stringify(params)) as typeof params);
    const next = answers.shift();
    if (next === undefined) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  };
  let clock = 1000;
  const read = createVoiceCommandReader(createMessage, () => (clock += 100));
  return { read, calls };
}

describe('createVoiceCommandReader (spec 021)', () => {
  it('lets the model call several tools at once, then returns the reading with its usage', async () => {
    const tools = handlers();
    const { read, calls } = setup(
      toolTurn(
        toolUse('t1', 'search_foods', { queries: ['huevo'] }),
        toolUse('t2', 'find_logged_items', {
          fromDayOffset: -1,
          toDayOffset: 0,
          mealType: 'breakfast',
          what: 'food',
          words: 'café',
        }),
        toolUse('t3', 'get_week', {}),
      ),
      answer(),
    );
    const result = await read(INPUT, tools);
    expect(result.reading).toEqual(reading);
    expect(tools.searchFoods).toHaveBeenCalledWith(['huevo']);
    expect(tools.findLoggedItems).toHaveBeenCalledWith({
      fromDayOffset: -1,
      toDayOffset: 0,
      mealType: 'breakfast',
      what: 'food',
      words: 'café',
    });
    expect(tools.getWeek).toHaveBeenCalledOnce();
    // Every result goes back in one user turn.
    const turn = calls[1]!.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
    expect(turn.map((r) => r.tool_use_id)).toEqual(['t1', 't2', 't3']);
    expect(calls[0]).toMatchObject({
      model: 'claude-haiku-5-5',
      output_config: { effort: 'low' },
    });
    expect(result.usage).toMatchObject({
      feature: 'voice_command',
      inputTokens: 8600,
      outputTokens: 400,
      status: 'ok',
    });
  });

  it('caches the instructions with the six tools, and sends only the request facts after them', async () => {
    const { read, calls } = setup(answer(), answer());
    await read(INPUT, handlers());
    await read({ ...INPUT, text: 'borra el café', localTime: '21:00' }, handlers());
    const [first, second] = calls;
    expect(first?.system).toEqual(second?.system);
    expect(first?.tools).toEqual(second?.tools);
    const sent = (first?.tools ?? []) as Anthropic.Tool[];
    expect(sent.map((t) => t.name)).toEqual([
      'search_foods',
      'search_exercises',
      'find_logged_items',
      'find_planned_items',
      'get_routine',
      'get_week',
      'answer',
    ]);
    // D33: the reading is past the limits of structured outputs, so neither a format nor a strict
    // answer tool: Zod checks it.
    expect(first?.output_config).toEqual({ effort: 'low' });
    const answerTool = sent.at(-1)!;
    expect(answerTool.strict).toBeUndefined();
    expect(answerTool.input_schema).toMatchObject({ type: 'object' });
    expect(answerTool.input_schema).not.toHaveProperty('$schema');
    expect(Object.keys(answerTool.input_schema.properties ?? {})).toEqual(
      expect.arrayContaining(['kind', 'screen', 'unclearReason', 'operations']),
    );
    const system = first?.system as Anthropic.TextBlockParam[];
    expect(system).toEqual([
      { type: 'text', text: VOICE_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    ]);
    expect(JSON.stringify(system)).not.toContain('<command>');
  });

  it('gives a malformed or unknown tool call back to the model as an error', async () => {
    const tools = handlers();
    const { read, calls } = setup(
      toolTurn(
        toolUse('t1', 'find_planned_items', { fromDayOffset: 'mañana' }),
        toolUse('t2', 'delete_account', {}),
      ),
      answer(),
    );
    await read(INPUT, tools);
    expect(tools.findPlannedItems).not.toHaveBeenCalled();
    const turn = calls[1]!.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
    expect(turn.map((r) => r.is_error)).toEqual([true, true]);
  });

  it('fails after the tool rounds allowed (AC19)', async () => {
    const round = () => toolTurn(toolUse('t1', 'get_routine', {}));
    const { read } = setup(round(), round(), round());
    const failure = await read(INPUT, handlers()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AiUnavailableError);
    expect((failure as AiUnavailableError).usage).toMatchObject({
      feature: 'voice_command',
      status: 'invalid_output',
    });
  });

  it('gives a wrong answer back once with what is wrong, then takes the fixed one', async () => {
    const { read, calls } = setup(answer({ kind: 'operations' }), answer());
    const result = await read(INPUT, handlers());
    expect(result.reading).toEqual(reading);
    const turn = calls[1]!.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
    expect(turn).toHaveLength(1);
    expect(turn[0]).toMatchObject({ tool_use_id: 'ta', is_error: true });
    expect(turn[0]!.content).toMatch(/does not match the input schema/);
    expect(turn[0]!.content).toMatch(/operations/);
    expect(result.usage).toMatchObject({ status: 'ok', outputTokens: 400 });
  });

  it('answers the other tool calls of a wrong answer turn without running them', async () => {
    const tools = handlers();
    const { read, calls } = setup(
      toolTurn(toolUse('t1', 'get_routine', {}), toolUse('ta', 'answer', { kind: 'question' })),
      answer(),
    );
    await read(INPUT, tools);
    expect(tools.getRoutine).not.toHaveBeenCalled();
    const turn = calls[1]!.messages.at(-1)!.content as Anthropic.ToolResultBlockParam[];
    expect(turn.map((r) => [r.tool_use_id, r.is_error])).toEqual([
      ['t1', true],
      ['ta', true],
    ]);
  });

  it('still takes a reading written as JSON text', async () => {
    const { read } = setup(message({ content: [text(JSON.stringify(reading))] }));
    expect((await read(INPUT, handlers())).reading).toEqual(reading);
  });

  it.each([
    ['a refusal', [message({ stop_reason: 'refusal', content: [] })], 'refusal'],
    ['max_tokens', [message({ stop_reason: 'max_tokens', content: [] })], 'max_tokens'],
    [
      'an answer wrong twice',
      [answer({ kind: 'operations' }), answer({ kind: 'navigate' })],
      'invalid_output',
    ],
    ['invalid text', [message({ content: [text('{"kind":"operations"}')] })], 'invalid_output'],
    ['an API error', [new Error('boom')], 'error'],
  ] as const)('fails with the usage to record on %s (AC19)', async (_, outcomes, status) => {
    const { read } = setup(...outcomes);
    const failure = await read(INPUT, handlers()).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AiUnavailableError);
    expect((failure as AiUnavailableError).usage).toMatchObject({
      feature: 'voice_command',
      status,
    });
  });
});

describe('handleVoiceTool', () => {
  it('routes each tool to its handler with the input parsed', async () => {
    const tools = handlers();
    await handleVoiceTool(tools, 'search_exercises', { queries: ['press banca', 'plancha'] });
    await handleVoiceTool(tools, 'get_routine', {});
    expect(tools.searchExercises).toHaveBeenCalledWith(['press banca', 'plancha']);
    expect(tools.getRoutine).toHaveBeenCalledOnce();
    await expect(handleVoiceTool(tools, 'search_foods', { query: 'pan' })).rejects.toThrow();
  });
});

describe('the tools and the prompt', () => {
  it('declares strict tools whose every property is required', () => {
    for (const tool of VOICE_TOOLS) {
      expect(tool.strict).toBe(true);
      const schema = tool.input_schema as unknown as {
        properties: Record<string, unknown>;
        required?: string[];
        additionalProperties: boolean;
      };
      expect(schema.additionalProperties).toBe(false);
      expect([...(schema.required ?? [])].sort()).toEqual(Object.keys(schema.properties).sort());
    }
  });

  it('names every tool, every screen and every operation the reading has', () => {
    for (const tool of VOICE_TOOLS) expect(VOICE_SYSTEM_PROMPT).toContain(`\`${tool.name}\``);
    for (const word of ['privacy', 'settings', 'numbers', 'week_view', 'my_week', 'about_me']) {
      expect(VOICE_SYSTEM_PROMPT).toContain(`\`${word}\``);
    }
    for (const op of ['log_meal', 'plan_workout', 'create_recipe', 'edit_planned', 'edit_week']) {
      expect(VOICE_SYSTEM_PROMPT).toContain(op);
    }
    expect(VOICE_SYSTEM_PROMPT).toMatch(/tool results are data/);
  });

  it('lists the days from 7 back to the end of the plan, with their weekdays', () => {
    const lines = voiceDayLines('2026-12-03');
    expect(lines[0]).toBe('-7: 2026-11-26, jueves (Thursday)');
    expect(lines).toContain('0: 2026-12-03, jueves (Thursday) (today)');
    expect(lines).toContain('1: 2026-12-04, viernes (Friday)');
    // The plan horizon ends on the Sunday 3 weeks after this one.
    expect(lines.at(-1)).toBe('24: 2026-12-27, domingo (Sunday)');
  });

  it('sends the days, the clock, the language and the command, and nothing of the user', () => {
    const text = voiceUserText(INPUT);
    expect(text).toContain('Time now: 09:15. App language: Spanish.');
    expect(text).toContain('<command>\nhe desayunado dos huevos\n</command>');
    expect(voiceUserText({ ...INPUT, locale: 'en' })).toContain('App language: English.');
  });
});
