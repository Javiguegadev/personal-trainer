import type Anthropic from '@anthropic-ai/sdk';
import type { TrainingAdaptationAiOutput, TrainingAdaptationAiSlice } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { AiUnavailableError, type CreateMessage } from '../../client';
import { FEATURES, MODELS } from '../../config';
import {
  ADAPTATION_PASSAGE_IDS,
  TRAINING_ADAPTATION_SYSTEM_PROMPT,
  createTrainingAdaptationExplainer,
  trainingAdaptationUserText,
} from './index';
import { adaptationJudgeUserText, createAdaptationJudge } from './judge';

const SLICE: TrainingAdaptationAiSlice = {
  locale: 'es',
  goal: 'gain',
  focus: 'strength',
  experience: 'intermediate',
  ageBand: '18-39',
  changes: [
    {
      ref: 1,
      kind: 'raise_weight',
      exercise: 'Press de banca',
      from: '60 kg x 8-12 reps',
      to: '62,5 kg x 8 reps',
      sessions: 2,
      candidates: [],
    },
    {
      ref: 2,
      kind: 'swap',
      exercise: null,
      from: null,
      to: null,
      sessions: 7,
      candidates: [
        {
          key: 'press-mancuernas',
          name: 'Press con mancuernas',
          tracking: 'weight_reps',
          primaryMuscles: ['chest'],
          equipment: ['dumbbell'],
        },
      ],
    },
  ],
  meanRpe: 7.5,
  tiredDays: 1,
  tiredSigns: [],
  memories: [{ category: 'training', text: 'Prefieres mancuernas' }],
};
const OUTPUT: TrainingAdaptationAiOutput = {
  summary: 'Has completado el rango en 2 sesiones [g-resistance-05].',
  cited: ['g-resistance-05'],
  reasons: [{ ref: 1, text: 'Has llegado al final del rango en todas las series.' }],
  swaps: [{ ref: 2, key: 'press-mancuernas' }],
};

const message = (over: Partial<Anthropic.Message>) =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: MODELS.opus,
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [],
    usage: { input_tokens: 1000, cache_read_input_tokens: 1000, output_tokens: 500 },
    ...over,
  }) as Anthropic.Message;
const answer = (input: unknown) =>
  message({
    stop_reason: 'tool_use',
    content: [
      { type: 'tool_use', id: 't1', name: 'answer', input, caller: { type: 'direct' } },
    ] as Anthropic.ContentBlock[],
  });

describe('the adaptive training prompt (spec 031)', () => {
  it('runs on Opus 5.5 without a tool loop, with its passages in the prompt', () => {
    expect(FEATURES.training_adaptation).toMatchObject({ model: MODELS.opus, maxToolRounds: 0 });
    for (const id of ADAPTATION_PASSAGE_IDS) {
      expect(TRAINING_ADAPTATION_SYSTEM_PROMPT).toContain(`\n[${id}] `);
    }
  });

  it('writes the changes, the candidates and the memories, and names no own exercise', () => {
    const text = trainingAdaptationUserText(SLICE);
    expect(text).toContain(
      '1. raise_weight | Press de banca | 60 kg x 8-12 reps -> 62,5 kg x 8 reps | sessions: 2',
    );
    expect(text).toContain('2. swap | (an exercise of their own, no name) | sessions: 7');
    expect(text).toContain('press-mancuernas | Press con mancuernas');
    expect(text).toContain('Prefieres mancuernas');
    expect(text).toContain('7.5 of 10');
    expect(text).toContain('Tiredness signs: none');
    const tired = trainingAdaptationUserText({ ...SLICE, tiredSigns: ['effort', 'sleep_stress'] });
    expect(tired).toContain('Tiredness signs: high effort in the sessions, days with');
  });

  it('reads the answer tool in one call and records its cost', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const create: CreateMessage = async (params) => {
      calls.push(params);
      return answer(OUTPUT);
    };
    const { output, usage } = await createTrainingAdaptationExplainer(create)({ slice: SLICE });
    expect(output).toEqual(OUTPUT);
    expect(usage).toMatchObject({ feature: 'training_adaptation', status: 'ok', costUsd: 0.018 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.tools!.map((t) => ('name' in t ? t.name : ''))).toEqual(['answer']);
  });

  it('throws with the usage on a refusal and on a second invalid answer', async () => {
    const refusal = createTrainingAdaptationExplainer(async () =>
      message({ stop_reason: 'refusal' }),
    );
    await expect(refusal({ slice: SLICE })).rejects.toMatchObject({ status: 'refusal' });
    const wrong = createTrainingAdaptationExplainer(async () => answer({ summary: 1 }));
    await expect(wrong({ slice: SLICE })).rejects.toBeInstanceOf(AiUnavailableError);
  });
});

describe('the judge of the eval (AC17)', () => {
  const input = {
    slice: SLICE,
    summary: null,
    reasons: [
      { ref: 1, text: 'Toca subir.', pick: null },
      { ref: 2, text: null, pick: 'Press con mancuernas' },
    ],
  };
  it('reads the texts as shown and returns the verdict', async () => {
    const text = adaptationJudgeUserText(input);
    expect(text).toContain('Summary: (fixed wording)');
    expect(text).toContain('2. (fixed wording) | new exercise: Press con mancuernas');
    const verdict = { truth: 5, usefulness: 4, reason: 'Short.' };
    const judge = createAdaptationJudge(async () =>
      message({
        content: [{ type: 'text', text: JSON.stringify(verdict) }] as Anthropic.ContentBlock[],
      }),
    );
    expect((await judge(input)).verdict).toEqual(verdict);
  });
});
