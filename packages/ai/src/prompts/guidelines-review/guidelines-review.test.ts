import type Anthropic from '@anthropic-ai/sdk';
import type { GuidelineReviewVerdict } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import type { StreamMessage } from '../../client';
import {
  GUIDELINES_REVIEW_RUBRIC,
  createGuidelinesReviewer,
  guidelinesReviewUserText,
  type GuidelineReviewInput,
} from './index';

const INPUT: GuidelineReviewInput = {
  sourceId: 'issn_creatine_2017',
  citation: 'Kreider R.B. et al., 2017. ISSN position stand: creatine. JISSN.',
  textKind: 'full_text',
  sourceText: 'A loading phase of about 0.3 g/kg/day for 5 to 7 days ...',
  passages: [
    { id: 'g-supplements-01', text: 'Creatine is the most studied ...', numbers: [] },
    {
      id: 'g-supplements-02',
      text: 'Loading uses about 0.3 g/kg a day for 5 to 7 days.',
      numbers: [0.3, 5, 7],
    },
  ],
};

const VERDICTS: GuidelineReviewVerdict[] = [
  { id: 'g-supplements-02', verdict: 'faithful', reason: 'Section "Loading".' },
  { id: 'g-supplements-01', verdict: 'overstated', reason: 'The source says "one of".' },
];

const message = (text: string, stop: Anthropic.StopReason = 'end_turn'): Anthropic.Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-fable-5-2',
    stop_reason: stop,
    stop_sequence: null,
    content: [{ type: 'text', text, citations: null }],
    usage: { input_tokens: 20_000, output_tokens: 3_000 },
  }) as Anthropic.Message;

describe('createGuidelinesReviewer (spec 029 AC12)', () => {
  it('asks Fable 5.2 with the rubric and returns the verdicts and the cost', async () => {
    const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const stream: StreamMessage = async (params) => {
      calls.push(params);
      return message(JSON.stringify({ verdicts: VERDICTS }));
    };
    let clock = 0;
    const review = createGuidelinesReviewer(stream, () => (clock += 1000));
    const result = await review(INPUT);
    expect(result.verdicts).toEqual(VERDICTS);
    expect(result.costUsd).toBeCloseTo((20_000 * 8 + 3_000 * 40) / 1_000_000);
    expect(result.latencyMs).toBe(1000);
    expect(calls[0]).toMatchObject({
      model: 'claude-fable-5-2',
      system: GUIDELINES_REVIEW_RUBRIC,
      output_config: { effort: 'high' },
    });
    expect(calls[0]).not.toHaveProperty('thinking');
  });

  it('gives the source, whether it is the full text, and each passage with its numbers', () => {
    const text = guidelinesReviewUserText(INPUT);
    expect(text).toContain('<source id="issn_creatine_2017" text="full text">\nKreider R.B.');
    expect(text).toContain('g-supplements-01 | numbers: none | Creatine is the most studied');
    expect(text).toContain('g-supplements-02 | numbers: 0.3, 5, 7 | Loading uses');
    expect(text).toContain('one verdict for each of the 2 passages');
    expect(guidelinesReviewUserText({ ...INPUT, textKind: 'abstract' })).toContain(
      'text="abstract only"',
    );
  });

  it('throws on a refusal, max_tokens, or a verdict missing or added', async () => {
    const reviewWith = (text: string, stop?: Anthropic.StopReason) =>
      createGuidelinesReviewer(async () => message(text, stop))(INPUT);
    await expect(reviewWith('', 'refusal')).rejects.toThrow('refusal');
    await expect(reviewWith('{"verdicts":', 'max_tokens')).rejects.toThrow('max_tokens');
    await expect(reviewWith(JSON.stringify({ verdicts: VERDICTS.slice(1) }))).rejects.toThrow(
      'asked g-supplements-01, g-supplements-02',
    );
    const extra = [...VERDICTS, { id: 'g-volume-01', verdict: 'faithful', reason: 'x' }];
    await expect(reviewWith(JSON.stringify({ verdicts: extra }))).rejects.toThrow('verdicts for');
    await expect(reviewWith('not json')).rejects.toThrow();
  });
});
