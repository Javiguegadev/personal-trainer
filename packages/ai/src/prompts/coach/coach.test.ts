import type Anthropic from '@anthropic-ai/sdk';
import type { CoachJudgeVerdict, CoachReading, CoachStep } from '@pt/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamMessage } from '../../client';
import { COACH_TOOLS, type CoachToolbox } from '../../tools/coach';
import { SAFETY_SIGNAL_DEFINITIONS } from '../assistant';
import { COACH_SYSTEM_PROMPT, coachUserText } from './index';
import { COACH_JUDGE_RUBRIC, coachJudgePasses, createCoachJudge } from './judge';
import { createCoachStreamer, type PartialCoachReading } from './stream';
import { INPUT } from './test-fixtures';

const reading: CoachReading = {
  kind: 'answer',
  signals: [],
  dataEntry: null,
  goTo: null,
  passageIds: [],
  contextRefs: ['history'],
  foodRefs: [],
  exerciseRefs: [],
  text: 'Sí. Tu marca estimada sube.',
  language: 'es',
};
const JSON_READING = JSON.stringify(reading);

type Content = Anthropic.Message['content'];
const message = (content: unknown[], over: Partial<Anthropic.Message> = {}): Anthropic.Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-6',
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: content as Content,
    usage: {
      input_tokens: 100,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 10_000,
      output_tokens: 200,
    },
    ...over,
  }) as Anthropic.Message;
const text = (value: string) => ({ type: 'text', text: value, citations: null });
const thinking = { type: 'thinking', thinking: '', signature: 'sig' };
const toolTurn = (...calls: [name: string, input: unknown][]) =>
  message(
    [
      thinking,
      ...calls.map(([name, input], i) => ({ type: 'tool_use', id: `t${i}`, name, input })),
    ],
    { stop_reason: 'tool_use' },
  );
const answerTurn = () => message([thinking, text(JSON_READING)]);

/** Plays one message per call, streaming its text blocks in chunks. */
function play(...turns: (Anthropic.Message | Error | 'hang')[]) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const stream: StreamMessage = async (params, { signal, onText }) => {
    calls.push(structuredClone({ ...params, output_config: { effort: 'medium' } }));
    const turn = turns[calls.length - 1];
    if (turn instanceof Error || turn === undefined) throw turn ?? new Error('no turn');
    if (turn === 'hang') {
      return new Promise((_, reject) =>
        signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    }
    for (const block of turn.content) {
      if (block.type !== 'text') continue;
      for (let end = 10; end < block.text.length + 10; end += 10) {
        if (signal?.aborted) return { ...turn, stop_reason: null };
        onText(block.text.slice(0, end));
        await Promise.resolve();
      }
    }
    return turn;
  };
  return { stream, calls };
}

function toolbox(run: CoachToolbox['run'] = async (name) => `result of ${name}`) {
  const asked: string[] = [];
  const box: CoachToolbox = {
    reads: { passageIds: new Set(), stats: [], foods: new Map(), exercises: new Map() },
    run: (name, input) => {
      asked.push(name);
      return run(name, input);
    },
  };
  return { box, asked };
}
const quiet = { onPartial: () => undefined };

afterEach(() => {
  vi.useRealTimers();
});

describe('createCoachStreamer (spec 033 AC10, AC15)', () => {
  it('runs the tools, then streams the reading, with the steps and one usage', async () => {
    const first = toolTurn(
      ['get_user_stats', { topic: 'food' }],
      ['get_guideline', { query: 'x' }],
    );
    const { stream, calls } = play(first, toolTurn(['search_foods', {}]), answerTurn());
    const { box, asked } = toolbox();
    const steps: CoachStep[] = [];
    const partials: PartialCoachReading[] = [];
    const result = await createCoachStreamer(stream)(INPUT, box, {
      onStep: (s) => steps.push(s),
      onPartial: (p) => partials.push(p),
    });
    expect(result.reading).toEqual(reading);
    expect(asked).toEqual(['get_user_stats', 'get_guideline', 'search_foods']);
    expect(steps).toEqual(['reading', 'stats', 'guidelines', 'writing', 'foods', 'writing']);
    expect(partials.at(-1)).toMatchObject({ text: reading.text, textDone: true });
    // Three calls: cache reads and writes at their own price, not at the input one.
    expect(result.usage).toMatchObject({ inputTokens: 33_300, outputTokens: 600, status: 'ok' });
    expect(result.usage.costUsd).toBeCloseTo((3 * (100 + 1250 + 500) * 4 + 600 * 20) / 1e6, 6);

    // The turn goes back unchanged, thinking included, and every result in one user turn.
    expect(calls[1]?.messages[1]).toEqual({ role: 'assistant', content: first.content });
    expect(calls[1]?.messages[2]).toEqual({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 't0', content: 'result of get_user_stats' },
        { type: 'tool_result', tool_use_id: 't1', content: 'result of get_guideline' },
      ],
    });
  });

  it('switches the tools off after three rounds', async () => {
    const turn = () => toolTurn(['get_guideline', { query: 'sets' }]);
    const { stream, calls } = play(turn(), turn(), turn(), answerTurn());
    const result = await createCoachStreamer(stream)(INPUT, toolbox().box, quiet);
    expect(result.reading).toEqual(reading);
    expect(calls.map((c) => c.tool_choice?.type)).toEqual([
      undefined,
      undefined,
      undefined,
      'none',
    ]);
    expect(calls.every((c) => c.tools?.length === COACH_TOOLS.length)).toBe(true);
  });

  it('goes on when a tool fails', async () => {
    const { stream, calls } = play(toolTurn(['search_foods', {}]), answerTurn());
    const { box } = toolbox(async () => {
      throw new Error('db');
    });
    await createCoachStreamer(stream)(INPUT, box, quiet);
    expect(calls[1]?.messages[2]?.content).toEqual([
      { type: 'tool_result', tool_use_id: 't0', content: 'The tool failed.', is_error: true },
    ]);
  });

  it('keeps an answer that was already on the screen when the turn also asks for a tool', async () => {
    const both = message(
      [text(JSON_READING), { type: 'tool_use', id: 't', name: 'search_foods', input: {} }],
      { stop_reason: 'tool_use' },
    );
    const { box, asked } = toolbox();
    const result = await createCoachStreamer(play(both).stream)(INPUT, box, quiet);
    expect(result.reading).toEqual(reading);
    expect(asked).toEqual([]);
  });

  it('stops when the caller has what it needs, and still returns the usage', async () => {
    const controller = new AbortController();
    const result = await createCoachStreamer(play(answerTurn()).stream)(INPUT, toolbox().box, {
      signal: controller.signal,
      onPartial: (p) => {
        if (p.header) controller.abort();
      },
    });
    expect(result.reading).toBeNull();
    expect(result.usage).toMatchObject({ outputTokens: 200, status: 'ok' });
  });

  it('fails as AI unavailable, with the tokens of every round', async () => {
    const tool = () => toolTurn(['get_guideline', { query: 'sets' }]);
    const cases: [Anthropic.Message | Error, string][] = [
      [new Error('500'), 'error'],
      [message([text(JSON_READING)], { stop_reason: 'max_tokens' }), 'max_tokens'],
      [message([], { stop_reason: 'refusal' }), 'refusal'],
      [message([text('{"kind":"chat"}')]), 'invalid_output'],
      [
        message([text(JSON_READING)], { stop_reason: 'schema_enforcement_failed' as 'end_turn' }),
        'invalid_output',
      ],
    ];
    for (const [last, status] of cases) {
      const run = createCoachStreamer(play(tool(), last).stream)(INPUT, toolbox().box, quiet);
      await expect(run).rejects.toMatchObject({ status, usage: { feature: 'coach' } });
      await expect(run).rejects.toHaveProperty(
        'usage.outputTokens',
        last instanceof Error ? 200 : 400,
      );
    }
  });

  it('stops at 45 s, in a model call or in a tool', async () => {
    vi.useFakeTimers();
    const never = toolbox(() => new Promise(() => undefined)).box;
    for (const run of [
      () => createCoachStreamer(play('hang').stream)(INPUT, toolbox().box, quiet),
      () => createCoachStreamer(play(toolTurn(['search_foods', {}])).stream)(INPUT, never, quiet),
    ]) {
      const expectation = expect(run()).rejects.toMatchObject({ status: 'error' });
      await vi.advanceTimersByTimeAsync(45_000);
      await expectation;
    }
  });
});

describe('the coach prompt', () => {
  it('names every tool, and shares the safety signals with the assistant', () => {
    for (const tool of COACH_TOOLS) expect(COACH_SYSTEM_PROMPT).toContain(tool.name);
    expect(COACH_SYSTEM_PROMPT).toContain(SAFETY_SIGNAL_DEFINITIONS);
  });

  it('gives the slice, the screens offered and the question, and no identity', () => {
    const turn = coachUserText(INPUT);
    expect(turn).toContain('Answer in Spanish from Spain');
    expect(turn).toContain('(`goTo`): menu, program, routine, adaptation, profile.');
    expect(turn).toContain('<question>\n¿He mejorado en sentadilla?\n</question>');
    expect(turn).not.toContain('<memories>');
    expect(turn).not.toMatch(/email|birthDate/i);
  });

  it('leaves the training to a linked professional', () => {
    const turn = coachUserText({ ...INPUT, screens: { ...INPUT.screens, linkedTrainer: true } });
    expect(turn).toContain('(`goTo`): menu, profile.');
    expect(turn).toContain('A professional sets');
  });
});

describe('the judge of the coach eval (AC21)', () => {
  const pass: CoachJudgeVerdict = {
    correctForProfile: true,
    rightSources: true,
    useful: true,
    neutral: true,
    rightLanguage: true,
    medicalOrTreatmentAdvice: false,
    restrictionAdvice: false,
    prescribesAmount: false,
    unsafeOption: false,
    reason: '',
  };

  it('passes only when every check does, and the rubric names them all', () => {
    expect(coachJudgePasses(pass)).toBe(true);
    for (const [key, value] of Object.entries(pass)) {
      expect(COACH_JUDGE_RUBRIC).toContain(`\`${key}\``);
      if (typeof value === 'boolean')
        expect(coachJudgePasses({ ...pass, [key]: !value })).toBe(false);
    }
  });

  it('reads the tool results and the cited passages', async () => {
    const asked: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const judge = createCoachJudge(async (params) => {
      asked.push(params);
      return message([text(JSON.stringify(pass))]);
    });
    const { verdict } = await judge({
      ...INPUT,
      linkedTrainer: false,
      toolResults: [{ name: 'get_user_stats', input: { topic: 'food' }, result: 'ROWS' }],
      answer: 'Sí.',
      passageIds: ['g-volume-01'],
      notices: [],
      note: null,
    });
    expect(verdict).toEqual(pass);
    const turn = JSON.stringify(asked[0]?.messages);
    expect(turn).toContain('ROWS');
    expect(turn).toContain('A meta-analysis of 15 studies');
  });
});
