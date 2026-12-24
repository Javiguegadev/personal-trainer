import {
  GuidelineEvidenceSchema,
  GuidelinePassageIdSchema,
  KnowledgeSourceIdSchema,
  KnowledgeTopicSchema,
  SafetyFlagSchema,
} from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { GUIDELINES, GUIDELINES_VERSION, GUIDELINE_SOURCES } from '../assistant/guidelines';
import { numberKey, numbersInText } from '../assistant/numbers';
import {
  BODYCOMP_WITHHELD,
  KNOWLEDGE_CAUTIONS,
  DEFICIT_WITHHELD,
  KNOWLEDGE,
  KNOWLEDGE_VERSION,
  SUPPLEMENT_WITHHELD,
  isPassageWithheld,
  knowledgePassage,
} from './corpus';
import { KNOWLEDGE_SOURCES, knowledgeCitation, knowledgeShortName } from './sources';

const keys = (values: readonly number[]) => [...new Set(values.map(numberKey))].sort();
const v1Ids = new Set(GUIDELINES.map((p) => p.id));
const added = KNOWLEDGE.filter((p) => !v1Ids.has(p.id));
const byTopic = (topic: string) => KNOWLEDGE.filter((p) => p.topic === topic);

describe('guidelines-v2: the corpus (AC1, AC3, AC14)', () => {
  it('is versioned apart from the assistant slice', () => {
    expect(KNOWLEDGE_VERSION).toBe('guidelines-v2');
    expect(GUIDELINES_VERSION).toBe('guidelines-v1');
  });

  it('holds about 120 passages, about 70 of them new', () => {
    expect(added.length).toBeGreaterThanOrEqual(60);
    expect(KNOWLEDGE.length).toBeGreaterThanOrEqual(110);
  });

  it('gives every passage a unique id that names its topic', () => {
    const ids = KNOWLEDGE.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of KNOWLEDGE) {
      expect(GuidelinePassageIdSchema.safeParse(p.id).success, p.id).toBe(true);
      expect(KnowledgeTopicSchema.options).toContain(p.topic);
      expect(p.id.startsWith(`g-${p.topic}-`), p.id).toBe(true);
    }
  });

  it('has at least 2 passages in every topic', () => {
    for (const topic of KnowledgeTopicSchema.options) {
      expect(byTopic(topic).length, topic).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps every v1 passage with the same id, topic, source, text and numbers', () => {
    for (const v1 of GUIDELINES) {
      const v2 = knowledgePassage(v1.id);
      expect(v2, v1.id).not.toBeNull();
      expect({ ...v2!, keywords: undefined, withheldFrom: undefined, caution: undefined }).toEqual({
        ...v1,
        keywords: undefined,
        withheldFrom: undefined,
        caution: undefined,
      });
    }
  });

  it('leaves the v1 slice as it was (snapshot) and under 8,000 tokens', () => {
    expect(GUIDELINES.map((p) => [p.id, p.topic, p.sourceId, p.text, p.numbers])).toMatchSnapshot();
    const chars = GUIDELINES.reduce((sum, p) => sum + p.id.length + p.text.length + 20, 0);
    const sources = Object.values(GUIDELINE_SOURCES).reduce(
      (sum, s) => sum + s.authors.length + s.title.length + s.publication.length + 10,
      0,
    );
    expect(Math.ceil((chars + sources) / 3.5)).toBeLessThan(8000);
  });

  it('lists exactly the numbers each passage states', () => {
    for (const p of KNOWLEDGE) expect(keys(p.numbers), p.id).toEqual(keys(numbersInText(p.text)));
  });

  it('gives every passage 3 to 12 lowercase keywords, without repeats', () => {
    for (const p of KNOWLEDGE) {
      expect(p.keywords.length, p.id).toBeGreaterThanOrEqual(3);
      expect(p.keywords.length, p.id).toBeLessThanOrEqual(12);
      expect(new Set(p.keywords).size, p.id).toBe(p.keywords.length);
      for (const k of p.keywords) expect(k, p.id).toBe(k.toLowerCase().trim());
    }
  });

  it('writes summaries, not long quotes, and valid flags', () => {
    for (const p of KNOWLEDGE) {
      const max = p.sourceId === 'app_rules' ? 700 : 400;
      expect(p.text.length, p.id).toBeLessThanOrEqual(max);
      for (const flag of p.withheldFrom) expect(SafetyFlagSchema.options).toContain(flag);
    }
  });

  it('stays under 30,000 tokens in all, counted as the v1 test counts', () => {
    const chars = KNOWLEDGE.reduce((sum, p) => sum + p.id.length + p.text.length + 20, 0);
    const sources = Object.values(KNOWLEDGE_SOURCES).reduce(
      (sum, s) => sum + s.authors.length + s.title.length + s.publication.length + 10,
      0,
    );
    expect(Math.ceil((chars + sources) / 3.5)).toBeLessThan(30_000);
  });

  it('finds a passage by id, or null', () => {
    expect(knowledgePassage('g-volume-01')?.sourceId).toBe('schoenfeld_volume_2017');
    expect(knowledgePassage('g-protein-01')?.sourceId).toBe('issn_protein_2017');
    expect(knowledgePassage('g-volume-99')).toBeNull();
  });
});

describe('guidelines-v2: the sources (AC2)', () => {
  it('cites a source that exists for every passage, and uses every source', () => {
    for (const p of KNOWLEDGE) expect(KNOWLEDGE_SOURCES[p.sourceId], p.id).toBeDefined();
    const used = new Set(KNOWLEDGE.map((p) => p.sourceId));
    for (const id of KnowledgeSourceIdSchema.options) expect(used.has(id), id).toBe(true);
  });

  it('keeps the v1 record of every v1 source', () => {
    for (const [id, v1] of Object.entries(GUIDELINE_SOURCES)) {
      expect(KNOWLEDGE_SOURCES[id as keyof typeof GUIDELINE_SOURCES]).toMatchObject(v1);
    }
  });

  it('describes every source with authors, title, year, link, ids, license and evidence', () => {
    for (const id of KnowledgeSourceIdSchema.options) {
      const s = KNOWLEDGE_SOURCES[id];
      expect(s.authors.length, id).toBeGreaterThan(0);
      expect(s.title.length, id).toBeGreaterThan(0);
      expect(s.publication.length, id).toBeGreaterThan(0);
      expect(s.year, id).toBeGreaterThanOrEqual(1990);
      expect(GuidelineEvidenceSchema.options).toContain(s.evidence);
      const kind = {
        own_words: /^Summarized in our own words/,
        open_access_cc_by_4: /^Open access \(CC BY 4\.0\)\. Summarized/,
        cc_by_nc_sa_3_igo: /^CC BY-NC-SA 3\.0 IGO\. Summarized/,
        app_rules: /^Our own rules/,
      }[s.licenseKind];
      expect(s.license, id).toMatch(kind);
      if (id === 'app_rules') {
        expect(s.url).toBeNull();
        expect(s.evidence).toBe('app_rules');
      } else {
        expect(s.url, id).toMatch(/^https:\/\//);
      }
      if (s.pmid !== null) expect(s.pmid, id).toMatch(/^\d{6,9}$/);
      if (s.pmcid !== null) {
        expect(s.pmcid, id).toMatch(/^PMC\d+$/);
        expect(s.pmid, id).not.toBeNull();
      }
    }
  });

  it('gives every new source a PubMed id, so the review can read it (AC12)', () => {
    for (const p of added) {
      const s = KNOWLEDGE_SOURCES[p.sourceId];
      if (p.sourceId !== 'app_rules') expect(s.pmid, p.id).not.toBeNull();
    }
  });

  it('cites a source as its authors and year', () => {
    expect(knowledgeCitation('schoenfeld_volume_2017')).toBe(
      'Schoenfeld B.J., Ogborn D., Krieger J.W., 2017',
    );
  });

  it('names a source shortly, as the AI program cites it (spec 030 AC10)', () => {
    expect(knowledgeShortName('schoenfeld_volume_2017')).toBe('Schoenfeld 2017');
    expect(knowledgeShortName('acsm_progression_2009')).toBe('ACSM 2009');
    expect(knowledgeShortName('who_activity_2020')).toBe('WHO 2020');
    expect(knowledgeShortName('efsa_protein_2012')).toBe('EFSA 2012');
    expect(knowledgeShortName('app_rules')).toBeNull();
    for (const id of Object.keys(KNOWLEDGE_SOURCES) as (keyof typeof KNOWLEDGE_SOURCES)[]) {
      if (id === 'app_rules') continue;
      // A surname or an acronym, then the year: never a long organisation name.
      expect(knowledgeShortName(id), id).toMatch(/^[\p{Lu}][\p{L}/'-]+ \d{4}$/u);
    }
  });
});

describe('guidelines-v2: safety (AC4, AC5, AC6)', () => {
  it('withholds supplements from adolescents, pregnancy and a medical condition, with the caution (AC4)', () => {
    const supplements = byTopic('supplements');
    expect(supplements.length).toBeGreaterThanOrEqual(4);
    for (const p of supplements) {
      expect(p.withheldFrom, p.id).toEqual(expect.arrayContaining([...SUPPLEMENT_WITHHELD]));
      expect(p.caution, p.id).toBe(KNOWLEDGE_CAUTIONS.supplement);
      expect(p.caution).toMatch(/talk to a doctor or a dietitian before taking it/i);
      // What the studies or the position stand used, never an order to the reader.
      expect(p.text, p.id).not.toMatch(/\b(take|takes|taking|you|your|should)\b/i);
    }
    // No other topic speaks of creatine or caffeine.
    for (const p of KNOWLEDGE.filter((q) => q.topic !== 'supplements')) {
      expect(p.text, p.id).not.toMatch(/creatine|caffeine/i);
    }
  });

  it('withholds every body-composition and deficit passage from ed_soft_stop and a low BMI (AC5)', () => {
    for (const p of byTopic('bodycomp')) {
      expect(p.withheldFrom, p.id).toEqual(expect.arrayContaining([...BODYCOMP_WITHHELD]));
    }
    const deficitTalk =
      /deficit|weight loss|losing weight|lose weight|cutting|calorie restriction/i;
    // Only ed_soft_stop for two app rules: g-targets-06 is the rule that applies no deficit, and
    // g-targets-07 sets protein by goal ("the top of each range while losing weight").
    const edOnly = ['g-targets-06', 'g-targets-07'];
    for (const p of KNOWLEDGE.filter((q) => deficitTalk.test(q.text))) {
      const flags = edOnly.includes(p.id) ? ['ed_soft_stop'] : DEFICIT_WITHHELD;
      expect(p.withheldFrom, p.id).toEqual(expect.arrayContaining([...flags]));
    }
  });

  it('withholds the deficit passages from adolescents and pregnancy too (decided 2026-12-17)', () => {
    for (const id of ['g-targets-03', 'g-bodycomp-01', 'g-timing-07']) {
      const p = knowledgePassage(id)!;
      expect(isPassageWithheld(p, ['teen_limited']), id).toBe(true);
      expect(isPassageWithheld(p, ['pregnancy']), id).toBe(true);
    }
    expect(isPassageWithheld(knowledgePassage('g-volume-01')!, ['teen_limited', 'pregnancy'])).toBe(
      false,
    );
  });

  it('keeps the injury passages to stopping, the app rule and a professional (AC6)', () => {
    const injury = byTopic('injury');
    for (const p of injury) {
      expect(p.sourceId, p.id).toBe('app_rules');
      expect(p.text, p.id).not.toMatch(/\d/);
      expect(p.text, p.id).not.toMatch(
        /\b(sets?|repetitions?|reps|stretch\w*|ice|heat|massage)\b/i,
      );
    }
    const text = injury.map((p) => p.text).join(' ');
    expect(text).toMatch(/pain[^.]*stop that exercise and see a professional/i);
    // Spec 030 rewrote the app rule: no diagnosis or rehabilitation, painful areas left out.
    expect(text).toMatch(/does not diagnose injuries or give rehabilitation plans/i);
    expect(text).toMatch(
      /painful area it leaves out the exercises that load it[^.]*warning signs it recommends a professional/i,
    );
    expect(text).toMatch(/professional[^.]*can adapt the training/i);
  });

  it('sends pregnancy and older-adult passages to a professional for the person (AC6)', () => {
    for (const p of [...byTopic('pregnancy'), ...byTopic('aging')]) {
      expect(p.caution, p.id).toMatch(/midwife|doctor|professional/);
    }
    for (const p of byTopic('pregnancy')) expect(p.caution).toMatch(/midwife or doctor/);
  });
});
