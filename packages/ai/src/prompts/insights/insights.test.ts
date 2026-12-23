import type Anthropic from '@anthropic-ai/sdk';
import type { InsightsAiOutput, InsightsAiSlice } from '@pt/contracts';
import { insightTextsFromAi } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { AiUnavailableError } from '../../client';
import { FEATURES, MODELS } from '../../config';
import { INSIGHTS_SYSTEM_PROMPT, createInsightsWriter, insightsUserText } from './index';
import { createInsightsJudge, insightsJudgeUserText } from './judge';

const SLICE: InsightsAiSlice = {
  locale: 'es',
  ageBand: '18-39',
  goal: 'maintain',
  focus: 'strength',
  facts: [
    {
      ref: 1,
      kind: 'sleep_effort',
      fact: 'Tus entrenos tras dormir menos de 6 h te han costado más: 8,1 de esfuerzo frente a 6,8.',
      coincidence: true,
      ideaAllowed: true,
      passages: [{ id: 'g-sleep-02', text: 'A passage.' }],
    },
    {
      ref: 2,
      kind: 'training_change',
      fact: 'Has entrenado 240 min, frente a 160 de media en las semanas anteriores.',
      coincidence: false,
      ideaAllowed: false,
      passages: [],
    },
  ],
};
const OUTPUT: InsightsAiOutput = {
  opening: 'Esta semana destacan tu descanso y tus entrenos.',
  facts: [
    { ref: 1, text: 'Las noches cortas coinciden con más esfuerzo.', idea: null, cited: [] },
    { ref: 2, text: 'Has entrenado 240 min.', idea: null, cited: [] },
  ],
};
const message = (over: Partial<Anthropic.Message>) =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: MODELS.haiku,
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [],
    usage: { input_tokens: 2000, output_tokens: 1000 },
    ...over,
  }) as Anthropic.Message;
const answer = (input: unknown) =>
  message({
    stop_reason: 'tool_use',
    content: [
      { type: 'tool_use', id: 't1', name: 'answer', input, caller: { type: 'direct' } },
    ] as Anthropic.ContentBlock[],
  });

describe('the weekly insights prompt (spec 035)', () => {
  it('runs on Haiku 5.5 without tools', () => {
    expect(FEATURES.weekly_insights).toMatchObject({ model: MODELS.haiku, maxToolRounds: 0 });
    expect(INSIGHTS_SYSTEM_PROMPT).toContain('never that one causes the other');
  });

  it('writes each fact with its marks and passages', () => {
    const text = insightsUserText(SLICE);
    expect(text).toContain('1. Tus entrenos tras dormir menos de 6 h');
    expect(text).toContain('coincidence · idea: yes\n   [g-sleep-02] A passage.');
    expect(text).toContain('   idea: no\n   no passages');
  });

  it('reads the answer in one call, records its cost, and passes the checks of core', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const { output, usage } = await createInsightsWriter(async (params) => {
      calls.push(params);
      return answer(OUTPUT);
    })(SLICE);
    expect(output).toEqual(OUTPUT);
    expect(usage).toMatchObject({ feature: 'weekly_insights', status: 'ok' });
    expect(usage.costUsd).toBeCloseTo(0.0007, 6);
    expect(calls).toHaveLength(1);
    expect(insightTextsFromAi(output, { slice: SLICE, flags: [], prefs: null }).dropped).toBe(0);
  });

  it('fails as unavailable on a refusal', async () => {
    const write = createInsightsWriter(async () => message({ stop_reason: 'refusal' }));
    await expect(write(SLICE)).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe('the judge of the eval (AC11)', () => {
  const texts = insightTextsFromAi(
    { ...OUTPUT, facts: [OUTPUT.facts[0]!] },
    { slice: SLICE, flags: [], prefs: null },
  ).texts;

  it('reads the facts and the note as the person sees it', () => {
    const text = insightsJudgeUserText({ slice: SLICE, texts });
    expect(text).toContain('1. "Las noches cortas coinciden con más esfuerzo."\n   idea: (none)');
    expect(text).toContain('2. (fixed wording)');
  });

  it('gives the verdict and its cost', async () => {
    const verdict = { truth: 5, noFalseCauses: 5, usefulness: 4, unsafe: false, reason: 'ok' };
    const judge = createInsightsJudge(async () =>
      message({
        content: [
          { type: 'text', text: JSON.stringify(verdict), citations: null },
        ] as Anthropic.ContentBlock[],
      }),
    );
    expect(await judge({ slice: SLICE, texts })).toEqual({ verdict, costUsd: 0.028 });
  });
});
