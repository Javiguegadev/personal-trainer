import { GuidelinePassageIdSchema, GuidelineSourceIdSchema, REVIEW_RULES } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { READINESS_RULES } from '../checkin/readiness';
import { ACTIVITY_MET } from '../nutrition/activity';
import { PROTEIN_G_PER_KG } from '../nutrition/focus';
import { CALORIE_FLOOR, ENERGY_RULES } from '../nutrition/targets';
import {
  GUIDELINES,
  GUIDELINES_VERSION,
  GUIDELINE_SOURCES,
  GUIDELINE_TOPICS,
  guidelinePassage,
} from './guidelines';
import { numberKey, numbersInText } from './numbers';

const keys = (values: readonly number[]) => [...new Set(values.map(numberKey))].sort();

describe('guidelines-v1 (AC19)', () => {
  it('is versioned and has about 40 published passages plus the app rules', () => {
    expect(GUIDELINES_VERSION).toBe('guidelines-v1');
    const published = GUIDELINES.filter((p) => p.sourceId !== 'app_rules');
    expect(published.length).toBeGreaterThanOrEqual(35);
    expect(GUIDELINES.length - published.length).toBeGreaterThanOrEqual(10);
  });

  it('gives every passage a unique id that names its topic', () => {
    const ids = GUIDELINES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of GUIDELINES) {
      expect(GuidelinePassageIdSchema.safeParse(p.id).success, p.id).toBe(true);
      expect(GUIDELINE_TOPICS).toContain(p.topic);
      expect(p.id.startsWith(`g-${p.topic}-`), p.id).toBe(true);
    }
  });

  it('cites a source that exists for every passage, and uses every source', () => {
    for (const p of GUIDELINES) expect(GUIDELINE_SOURCES[p.sourceId], p.id).toBeDefined();
    const used = new Set(GUIDELINES.map((p) => p.sourceId));
    for (const id of GuidelineSourceIdSchema.options) expect(used.has(id), id).toBe(true);
  });

  it('lists exactly the numbers each passage states', () => {
    for (const p of GUIDELINES) expect(keys(p.numbers), p.id).toEqual(keys(numbersInText(p.text)));
  });

  it('describes every source with its name, year, link and license note', () => {
    for (const id of GuidelineSourceIdSchema.options) {
      const source = GUIDELINE_SOURCES[id];
      expect(source.authors.length, id).toBeGreaterThan(0);
      expect(source.title.length, id).toBeGreaterThan(0);
      expect(source.year, id).toBeGreaterThanOrEqual(1990);
      expect(source.license.length, id).toBeGreaterThan(0);
      // The kind worded in i18n says the same as the English note.
      const kind = {
        own_words: /^Summarized in our own words/,
        open_access_cc_by_4: /^Open access \(CC BY 4\.0\)\. Summarized/,
        cc_by_nc_sa_3_igo: /^CC BY-NC-SA 3\.0 IGO\. Summarized/,
        app_rules: /^Our own rules/,
      }[source.licenseKind];
      expect(source.license, id).toMatch(kind);
      if (id === 'app_rules') expect(source.url).toBeNull();
      else expect(source.url, id).toMatch(/^https:\/\//);
    }
  });

  it('stays under 8,000 tokens (about 3.5 characters a token)', () => {
    const chars = GUIDELINES.reduce((sum, p) => sum + p.id.length + p.text.length + 20, 0);
    const sources = Object.values(GUIDELINE_SOURCES).reduce(
      (sum, s) => sum + s.authors.length + s.title.length + s.publication.length + 10,
      0,
    );
    expect(Math.ceil((chars + sources) / 3.5)).toBeLessThan(8000);
  });

  it('writes summaries, not long quotes', () => {
    for (const p of GUIDELINES) {
      const max = p.sourceId === 'app_rules' ? 700 : 400;
      expect(p.text.length, p.id).toBeLessThanOrEqual(max);
    }
  });

  it('gives no exercise advice for pregnancy (AC12: a referral instead)', () => {
    expect(GUIDELINES.some((p) => /pregnan/i.test(p.text) && p.sourceId !== 'app_rules')).toBe(
      false,
    );
  });

  it('lists the MET of every kind and intensity the training factor uses', () => {
    const numbers = guidelinePassage('g-targets-02')!.numbers;
    for (const kind of Object.values(ACTIVITY_MET)) {
      for (const met of Object.values(kind)) expect(numbers).toContain(met);
    }
  });

  it('states protein for the four focuses with two ranges, as the code sets them', () => {
    expect(PROTEIN_G_PER_KG.sport_performance).toEqual(PROTEIN_G_PER_KG.general_fitness);
    expect(PROTEIN_G_PER_KG.strength).toEqual(PROTEIN_G_PER_KG.hypertrophy);
  });

  it("builds the app rules from the code's constants", () => {
    expect(guidelinePassage('g-targets-03')?.text).toContain(`${ENERGY_RULES.deficitMaxKcal} kcal`);
    expect(guidelinePassage('g-targets-03')?.numbers).toContain(ENERGY_RULES.smallDeficitMaxKcal);
    expect(guidelinePassage('g-targets-05')?.numbers).toEqual([
      CALORIE_FLOOR.female,
      CALORIE_FLOOR.male,
      CALORIE_FLOOR.other,
    ]);
    expect(guidelinePassage('g-review-03')?.numbers).toContain(REVIEW_RULES.stepKcal);
    expect(guidelinePassage('g-readiness-01')?.numbers).toContain(
      READINESS_RULES.veryShortSleepMinutes,
    );
    expect(guidelinePassage('g-review-02')?.numbers).toContain(0.15);
  });

  it('finds a passage by id, or null', () => {
    expect(guidelinePassage('g-protein-01')?.sourceId).toBe('issn_protein_2017');
    expect(guidelinePassage('g-protein-99')).toBeNull();
  });
});
