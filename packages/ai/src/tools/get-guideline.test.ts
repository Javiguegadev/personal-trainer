import { KNOWLEDGE_LIMITS } from '@pt/contracts';
import { KNOWLEDGE, KNOWLEDGE_VERSION } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { GET_GUIDELINE_TOOL, answerGetGuideline } from './get-guideline';

/** Counted as the guideline tests count tokens: about 3.5 characters a token. */
const tokens = (text: string) => Math.ceil(text.length / 3.5);

describe('get_guideline (spec 029 AC9, AC14)', () => {
  it('takes a query, a topic or ids; the flags are not part of its input', () => {
    const schema = GET_GUIDELINE_TOOL.input_schema as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties).sort()).toEqual(['ids', 'query', 'topic']);
    expect(GET_GUIDELINE_TOOL.description).toContain(KNOWLEDGE_VERSION);
  });

  it('answers the version, a header and one row per passage', () => {
    const answer = answerGetGuideline({ query: 'how many weekly sets per muscle' }, []);
    const [version, header, first] = answer.split('\n');
    expect(version).toBe('guidelines-v2');
    expect(header).toBe('id | topic | citation | evidence | caution | summary');
    expect(first).toMatch(
      /^g-volume-\d{2} \| volume \| Schoenfeld B\.J\., .*, 2017 \| meta_analysis \| - \| /,
    );
  });

  it('carries the caution and withholds by the flags the caller passes', () => {
    const adult = answerGetGuideline({ topic: 'supplements' }, []);
    expect(adult).toContain(
      'g-supplements-01 | supplements | Kreider R.B. et al., 2017 | position_stand | Talk to a doctor or a dietitian before taking it. |',
    );
    const teen = answerGetGuideline({ topic: 'supplements', ids: null }, ['teen_limited']);
    expect(teen).not.toContain('g-supplements-');
    expect(teen).toContain('No passage found.');
  });

  it('lists ids it cannot give, unknown or withheld alike', () => {
    const answer = answerGetGuideline({ ids: ['g-volume-01', 'g-supplements-02', 'g-nope-01'] }, [
      'pregnancy',
    ]);
    expect(answer).toContain('g-volume-01 | volume');
    expect(answer.split('\n').at(-1)).toBe('Not available: g-supplements-02, g-nope-01');
  });

  it('answers an invalid input with an error text instead of throwing', () => {
    for (const input of [
      {},
      null,
      'deload',
      { query: 'ab' },
      { topic: 'cardio' },
      { ids: ['x'] },
    ]) {
      const answer = answerGetGuideline(input, []);
      expect(answer).toMatch(/^Error: invalid input/);
    }
  });

  it('stays under 2,000 tokens with the 8 longest passages', () => {
    const longest = [...KNOWLEDGE].sort((a, b) => b.text.length - a.text.length);
    const ids = longest.slice(0, KNOWLEDGE_LIMITS.idsMax).map((p) => p.id);
    const answer = answerGetGuideline({ ids }, []);
    expect(answer.split('\n')).toHaveLength(2 + KNOWLEDGE_LIMITS.idsMax);
    expect(tokens(answer)).toBeLessThan(2000);
  });

  it('keeps the rows parseable: no summary or caution holds the separator', () => {
    for (const p of KNOWLEDGE) {
      expect(p.text, p.id).not.toContain('|');
      expect(p.caution ?? '', p.id).not.toContain('|');
    }
  });
});
