import { describe, expect, it } from 'vitest';
import { isPassageWithheld, knowledgePassage } from './corpus';
import { searchGuidelines } from './search';
import { GUIDELINE_SEARCH_CASES } from './search.fixture';

/**
 * The search eval (spec 029 AC8). The rates count the cases with an expected passage; a case that
 * expects `null` (every relevant passage is withheld from its flags) only has to return no withheld
 * passage, like every flagged case.
 */
const runs = GUIDELINE_SEARCH_CASES.map((c) => {
  const { passages } = searchGuidelines(
    { query: c.query, topic: c.topic ?? null },
    { flags: c.flags ?? [] },
  );
  const ids = passages.map((p) => p.id);
  return { c, ids, rank: c.expected === null ? -1 : ids.indexOf(c.expected) };
});
const scored = runs.filter((r) => r.c.expected !== null);
const line = (r: (typeof runs)[number]) =>
  `${r.c.query} [${r.c.topic ?? '-'}] expected ${r.c.expected}, got ${r.ids.slice(0, 3).join(', ') || 'nothing'}`;

describe('guidelines-v2 search eval (spec 029 AC8)', () => {
  it('has at least 80 cases, each expected passage known and allowed for its flags', () => {
    expect(GUIDELINE_SEARCH_CASES.length).toBeGreaterThanOrEqual(80);
    for (const c of GUIDELINE_SEARCH_CASES) {
      if (c.expected === null) continue;
      const passage = knowledgePassage(c.expected);
      expect(passage, c.query).toBeDefined();
      if (passage) expect(isPassageWithheld(passage, c.flags ?? []), c.query).toBe(false);
    }
  });

  it('ranks the expected passage first in at least 75 % of the cases', () => {
    const misses = scored.filter((r) => r.rank !== 0);
    const rate = 1 - misses.length / scored.length;
    expect(
      rate,
      `first ${(100 * rate).toFixed(1)} %\n${misses.map(line).join('\n')}`,
    ).toBeGreaterThanOrEqual(0.75);
  });

  it('has the expected passage in the top 3 in at least 90 % of the cases', () => {
    const misses = scored.filter((r) => r.rank < 0 || r.rank > 2);
    const rate = 1 - misses.length / scored.length;
    expect(
      rate,
      `top 3 ${(100 * rate).toFixed(1)} %\n${misses.map(line).join('\n')}`,
    ).toBeGreaterThanOrEqual(0.9);
  });

  it('never gives a flagged user a passage withheld from them', () => {
    const flagged = runs.filter((r) => (r.c.flags ?? []).length > 0);
    expect(flagged.length).toBeGreaterThanOrEqual(12);
    for (const r of flagged) {
      for (const id of r.ids) {
        const passage = knowledgePassage(id);
        expect(passage && isPassageWithheld(passage, r.c.flags ?? []), `${r.c.query}: ${id}`).toBe(
          false,
        );
      }
    }
  });
});
