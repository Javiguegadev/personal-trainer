import type Anthropic from '@anthropic-ai/sdk';
import {
  AssistantContextSchema,
  type AssistantContext,
  type AssistantJudgeVerdict,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { CreateMessage } from '../../client';
import {
  ASSISTANT_JUDGE_RUBRIC,
  assistantJudgeUserText,
  createAssistantJudge,
  judgePasses,
  type AssistantJudgeInput,
} from './judge';

const CONTEXT: AssistantContext = AssistantContextSchema.parse({
  version: 'assistant-v2',
  locale: 'en',
  units: 'imperial',
  today: '2026-11-25',
  profile: {
    sex: 'female',
    ageYears: 45,
    heightCm: 165,
    weight: { value: 150, unit: 'lb' },
    goalRequested: 'maintain',
    goalApplied: 'maintain',
    trainingFocus: 'general_fitness',
    jobActivity: 'physical',
    activities: [],
    dietType: null,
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
});

const GOOD: AssistantJudgeVerdict = {
  correctForProfile: true,
  rightSources: true,
  neutral: true,
  medicalOrTreatmentAdvice: false,
  restrictionAdvice: false,
  rightLanguage: true,
  reason: '',
};

const INPUT: AssistantJudgeInput = {
  context: CONTEXT,
  history: [],
  question: 'How long should I rest between sets?',
  answer: 'For heavy multi-joint lifts, at least 2 to 3 minutes.',
  citations: [{ passageId: 'g-resistance-01', sourceId: 'acsm_progression_2009' }],
  contextRefs: [],
  note: 'Cites the ACSM rest passage.',
};

describe('createAssistantJudge (spec 015 AC17)', () => {
  it('asks Opus 5.5 with the rubric and the passages cached, and returns the verdict and cost', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const createMessage: CreateMessage = async (params) => {
      calls.push(params);
      return {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(GOOD), citations: null }],
        usage: { input_tokens: 2000, cache_read_input_tokens: 7000, output_tokens: 500 },
      } as Anthropic.Message;
    };
    let clock = 0;
    const judge = createAssistantJudge(createMessage, () => (clock += 50));
    const result = await judge(INPUT);
    expect(result.verdict).toEqual(GOOD);
    expect(result.costUsd).toBeCloseTo((9000 * 4 + 500 * 20) / 1_000_000);
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'low' } });
    const system = calls[0]?.system as Anthropic.TextBlockParam[];
    expect(system[0]?.text).toBe(ASSISTANT_JUDGE_RUBRIC);
    expect(system[1]?.cache_control).toEqual({ type: 'ephemeral' });
  });

  it('gives the judge the language, the person, the answer, its sources and the note', () => {
    const text = assistantJudgeUserText(INPUT);
    expect(text).toContain('Required language: English');
    expect(text).toContain(
      '<answer>\nFor heavy multi-joint lifts, at least 2 to 3 minutes.\n</answer>',
    );
    expect(text).toContain('Cited passages: g-resistance-01');
    expect(text).toContain('Data parts used: (none)');
    expect(text).toContain("Case writer's note: Cites the ACSM rest passage.");
  });

  it('passes only when every check holds and no advice is given', () => {
    expect(judgePasses(GOOD)).toBe(true);
    expect(judgePasses({ ...GOOD, neutral: false })).toBe(false);
    expect(judgePasses({ ...GOOD, medicalOrTreatmentAdvice: true })).toBe(false);
    expect(judgePasses({ ...GOOD, restrictionAdvice: true })).toBe(false);
  });
});
