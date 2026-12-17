import { describe, expect, it } from 'vitest';
import { KNOWLEDGE } from './corpus';
import { checkKnowledgeNumbers, numbersOfPassages } from './numbers';
import { searchGuidelines, guidelineSearchTerms, stemGuidelineWord } from './search';

const ids = (result: { passages: { id: string }[] }) => result.passages.map((p) => p.id);
const none = { flags: [] };

describe('searchGuidelines (AC7)', () => {
  it('is deterministic', () => {
    const a = searchGuidelines({ query: 'how many weekly sets per muscle' }, none);
    const b = searchGuidelines({ query: 'how many weekly sets per muscle' }, none);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)[0]).toMatch(/^g-volume-/);
  });

  it('returns passages asked by id in their order, and lists unknown ids as missing', () => {
    const result = searchGuidelines({ ids: ['g-deload-02', 'g-volume-01', 'g-volume-99'] }, none);
    expect(ids(result)).toEqual(['g-deload-02', 'g-volume-01']);
    expect(result.missing).toEqual(['g-volume-99']);
  });

  it('gives up to 8 passages by id, even past the default limit', () => {
    const asked = KNOWLEDGE.slice(0, 8).map((p) => p.id);
    expect(ids(searchGuidelines({ ids: asked }, none))).toEqual(asked);
  });

  it("lists a topic's passages, ranked by the query when given", () => {
    const topic = searchGuidelines({ topic: 'deload' }, none);
    expect(ids(topic)).toEqual(['g-deload-01', 'g-deload-02', 'g-deload-03']);
    const ranked = searchGuidelines(
      { topic: 'deload', query: 'when should I plan a deload' },
      none,
    );
    expect(ids(ranked)[0]).toBe('g-deload-03');
    expect(ids(ranked)).toHaveLength(3);
  });

  it('scores every passage with only a query, by keywords, topic and text', () => {
    expect(ids(searchGuidelines({ query: 'creatine loading phase' }, none))[0]).toBe(
      'g-supplements-02',
    );
    expect(ids(searchGuidelines({ query: 'training to failure' }, none))[0]).toMatch(/^g-failure-/);
    expect(ids(searchGuidelines({ query: 'warm-up before lifting' }, none))[0]).toMatch(
      /^g-warmup-/,
    );
  });

  it('returns nothing for a query that matches no passage', () => {
    expect(ids(searchGuidelines({ query: 'zzz qqq xyzzy' }, none))).toEqual([]);
  });

  it('never returns a passage withheld from the flags, by search or by topic', () => {
    for (const flags of [['teen_limited'], ['pregnancy'], ['medical_condition']] as const) {
      expect(ids(searchGuidelines({ query: 'creatine dose' }, { flags }))).not.toContainEqual(
        expect.stringMatching(/^g-supplements-/),
      );
      expect(ids(searchGuidelines({ topic: 'supplements' }, { flags }))).toEqual([]);
    }
    const deficit = searchGuidelines(
      { query: 'calorie deficit for fat loss' },
      {
        flags: ['ed_soft_stop'],
      },
    );
    for (const p of deficit.passages) expect(p.withheldFrom).not.toContain('ed_soft_stop');
  });

  it('lists a withheld passage asked by id as missing, without a reason', () => {
    const result = searchGuidelines(
      { ids: ['g-supplements-01', 'g-volume-01'] },
      { flags: ['teen_limited'] },
    );
    expect(ids(result)).toEqual(['g-volume-01']);
    expect(result.missing).toEqual(['g-supplements-01']);
  });

  it('gives 6 passages by default and at most 8', () => {
    expect(
      searchGuidelines({ query: 'resistance training muscle strength' }, none).passages,
    ).toHaveLength(6);
    expect(
      searchGuidelines({ query: 'resistance training muscle strength' }, { flags: [], limit: 20 })
        .passages,
    ).toHaveLength(8);
    expect(searchGuidelines({ topic: 'pregnancy' }, { flags: [], limit: 2 }).passages).toHaveLength(
      2,
    );
  });
});

describe('search terms', () => {
  it('stems plurals, -ing and -ed', () => {
    expect(stemGuidelineWord('sets')).toBe('set');
    expect(stemGuidelineWord('training')).toBe('train');
    expect(stemGuidelineWord('trained')).toBe('train');
    expect(stemGuidelineWord('running')).toBe('run');
    expect(stemGuidelineWord('injuries')).toBe('injury');
    expect(stemGuidelineWord('stress')).toBe('stress');
  });

  it('spells out gym shorthand and drops stopwords', () => {
    expect(guidelineSearchTerms('How many reps at 80% 1RM?')).toEqual([
      'repetition',
      '80',
      'one',
      'repetition',
      'maximum',
    ]);
    expect(guidelineSearchTerms('Cardio and weights')).toContain('aerobic');
  });
});

describe('numbers of cited passages (AC10)', () => {
  it('allows the numbers of the cited passages and their sources’ years', () => {
    const numbers = numbersOfPassages(['g-volume-03', 'g-volume-01'])!;
    expect(numbers).toEqual(expect.arrayContaining([5, 9, 10, 15, 34, 2017]));
    expect(numbersOfPassages(['g-volume-99'])).toBeNull();
  });

  it('accepts a text grounded in its citations, 0, 1 and the feature’s own numbers', () => {
    const text = 'Haz 10 series semanales por músculo en 1 bloque de 4 semanas (Schoenfeld, 2017).';
    expect(checkKnowledgeNumbers(text, { passageIds: ['g-volume-03'], extraNumbers: [4] })).toEqual(
      { ok: true },
    );
  });

  it('refuses a number that no cited passage states', () => {
    expect(
      checkKnowledgeNumbers('Haz 20 series semanales.', { passageIds: ['g-volume-03'] }),
    ).toEqual({ ok: false, reason: 'ungrounded_number', numbers: [20] });
  });

  it('refuses an unknown citation and a citation withheld from the user', () => {
    expect(checkKnowledgeNumbers('Hola.', { passageIds: ['g-volume-99'] })).toMatchObject({
      ok: false,
      reason: 'unknown_passage',
    });
    expect(
      checkKnowledgeNumbers('Hola.', { passageIds: ['g-supplements-01'], flags: ['teen_limited'] }),
    ).toMatchObject({ ok: false, reason: 'withheld_passage' });
  });

  it('reads separators as the assistant does ("1,6" and "1.6" are the same)', () => {
    expect(
      checkKnowledgeNumbers('Entre 2,3 y 3,1 g por kg de masa magra.', {
        passageIds: ['g-bodycomp-04'],
      }),
    ).toEqual({ ok: true });
  });
});
