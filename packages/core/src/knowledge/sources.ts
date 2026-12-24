import type { GuidelineEvidence, GuidelineSourceId, KnowledgeSourceId } from '@pt/contracts';
import { GUIDELINE_SOURCES, type GuidelineSource } from '../assistant/guidelines';

/**
 * The sources of `guidelines-v2` (spec 029 AC2): v1's, unchanged, plus the new ones. Each was checked
 * on 2026-12-17 against PubMed (title, authors, year, DOI) and, for its license, Europe PMC. A
 * `licenseKind` of `own_words` claims nothing about the source's license: the summaries are ours.
 */
export interface KnowledgeSource extends GuidelineSource {
  /** How 030 and 033 name it ("una guía", "una revisión de estudios"…). */
  evidence: GuidelineEvidence;
  /** The PubMed id, when it has one. */
  pmid: string | null;
  /** The open-access full text in PubMed Central, read by the fidelity review (AC12). */
  pmcid: string | null;
}

const OWN_WORDS = 'Summarized in our own words; no text, table or figure reproduced.';
const CC_BY = `Open access (CC BY 4.0). ${OWN_WORDS}`;

type V1Extra = Pick<KnowledgeSource, 'evidence' | 'pmid' | 'pmcid'>;

/** What v1's sources lack in v2. Their v1 record (`GUIDELINE_SOURCES`) does not change. */
const V1_EXTRA: Readonly<Record<GuidelineSourceId, V1Extra>> = {
  mifflin_1990: { evidence: 'study', pmid: '2305711', pmcid: null },
  fao_who_unu_2004: { evidence: 'guideline', pmid: null, pmcid: null },
  ainsworth_2011: { evidence: 'study', pmid: '21681120', pmcid: null },
  issn_protein_2017: { evidence: 'position_stand', pmid: '28642676', pmcid: 'PMC5477153' },
  morton_2018: { evidence: 'meta_analysis', pmid: '28698222', pmcid: 'PMC5867436' },
  efsa_protein_2012: { evidence: 'guideline', pmid: null, pmcid: null },
  acsm_and_dc_2016: { evidence: 'position_stand', pmid: '26920240', pmcid: null },
  /** A paper of the IOC consensus conference on sports nutrition (2010). */
  burke_2011: { evidence: 'consensus', pmid: '21660838', pmcid: null },
  efsa_carbs_fibre_2010: { evidence: 'guideline', pmid: null, pmcid: null },
  efsa_fats_2010: { evidence: 'guideline', pmid: null, pmcid: null },
  efsa_water_2010: { evidence: 'guideline', pmid: null, pmcid: null },
  /**
   * The guideline is a WHO book; its recommendations are published with the guideline group's paper
   * (Bull F.C. et al., Br J Sports Med 2020), which the fidelity review reads.
   */
  who_activity_2020: { evidence: 'guideline', pmid: '33239350', pmcid: 'PMC7719906' },
  acsm_progression_2009: { evidence: 'position_stand', pmid: '19204579', pmcid: null },
  aasm_srs_sleep_2015: { evidence: 'consensus', pmid: '25979105', pmcid: 'PMC4442216' },
  glim_2019: { evidence: 'consensus', pmid: '30181091', pmcid: null },
  app_rules: { evidence: 'app_rules', pmid: null, pmcid: null },
};

type NewSourceId = Exclude<KnowledgeSourceId, GuidelineSourceId>;

/** The sources new in v2 ("Sources" of spec 029, with the changes its Progress lists). */
const NEW_SOURCES: Readonly<Record<NewSourceId, KnowledgeSource>> = {
  schoenfeld_volume_2017: {
    authors: 'Schoenfeld B.J., Ogborn D., Krieger J.W.',
    title:
      'Dose-response relationship between weekly resistance training volume and increases in muscle mass: a systematic review and meta-analysis',
    publication: 'Journal of Sports Sciences',
    year: 2017,
    url: 'https://doi.org/10.1080/02640414.2016.1210197',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '27433992',
    pmcid: null,
  },
  schoenfeld_frequency_2016: {
    authors: 'Schoenfeld B.J., Ogborn D., Krieger J.W.',
    title:
      'Effects of resistance training frequency on measures of muscle hypertrophy: a systematic review and meta-analysis',
    publication: 'Sports Medicine',
    year: 2016,
    url: 'https://doi.org/10.1007/s40279-016-0543-8',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '27102172',
    pmcid: null,
  },
  grgic_frequency_2018: {
    authors: 'Grgic J., Schoenfeld B.J., Davies T.B., Lazinica B., Krieger J.W., Pedisic Z.',
    title:
      'Effect of resistance training frequency on gains in muscular strength: a systematic review and meta-analysis',
    publication: 'Sports Medicine',
    year: 2018,
    url: 'https://doi.org/10.1007/s40279-018-0872-x',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '29470825',
    pmcid: null,
  },
  schoenfeld_load_2017: {
    authors: 'Schoenfeld B.J., Grgic J., Ogborn D., Krieger J.W.',
    title:
      'Strength and hypertrophy adaptations between low- vs. high-load resistance training: a systematic review and meta-analysis',
    publication: 'Journal of Strength and Conditioning Research',
    year: 2017,
    url: 'https://doi.org/10.1519/JSC.0000000000002200',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '28834797',
    pmcid: null,
  },
  grgic_failure_2022: {
    authors: 'Grgic J., Schoenfeld B.J., Orazem J., Sabol F.',
    title:
      'Effects of resistance training performed to repetition failure or non-failure on muscular strength and hypertrophy: a systematic review and meta-analysis',
    publication: 'Journal of Sport and Health Science',
    year: 2022,
    url: 'https://doi.org/10.1016/j.jshs.2021.01.007',
    // Open access under CC BY-NC-ND 4.0: summarized, never reproduced.
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '33497853',
    pmcid: 'PMC9068575',
  },
  bell_deload_2023: {
    authors: 'Bell L., Strafford B.W., Coleman M., Androulakis Korakakis P., Nolan D.',
    title:
      'Integrating deloading into strength and physique sports training programmes: an international Delphi consensus approach',
    publication: 'Sports Medicine - Open',
    year: 2023,
    url: 'https://doi.org/10.1186/s40798-023-00633-0',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'consensus',
    pmid: '37730925',
    pmcid: 'PMC10511399',
  },
  fradkin_warmup_2010: {
    authors: 'Fradkin A.J., Zazryn T.R., Smoliga J.M.',
    title: 'Effects of warming-up on physical performance: a systematic review with meta-analysis',
    publication: 'Journal of Strength and Conditioning Research',
    year: 2010,
    url: 'https://doi.org/10.1519/JSC.0b013e3181c643a0',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'meta_analysis',
    pmid: '19996770',
    pmcid: null,
  },
  schumann_concurrent_2022: {
    authors:
      'Schumann M., Feuerbacher J.F., Sünkeler M., Freitag N., Rønnestad B.R., Doma K., Lundberg T.R.',
    title:
      'Compatibility of concurrent aerobic and strength training for skeletal muscle size and function: an updated systematic review and meta-analysis',
    publication: 'Sports Medicine',
    year: 2022,
    url: 'https://doi.org/10.1007/s40279-021-01587-7',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'meta_analysis',
    pmid: '34757594',
    pmcid: 'PMC8891239',
  },
  nsca_older_2019: {
    authors:
      'Fragala M.S., Cadore E.L., Dorgo S., Izquierdo M., Kraemer W.J., Peterson M.D., Ryan E.D.',
    title:
      'Resistance training for older adults: position statement from the National Strength and Conditioning Association',
    publication: 'Journal of Strength and Conditioning Research',
    year: 2019,
    url: 'https://doi.org/10.1519/JSC.0000000000003230',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'position_stand',
    pmid: '31343601',
    pmcid: null,
  },
  icfsr_older_2021: {
    authors: 'Izquierdo M., Merchant R.A., Morley J.E. et al.',
    title:
      'International exercise recommendations in older adults (ICFSR): expert consensus guidelines',
    publication: 'The Journal of Nutrition, Health & Aging',
    year: 2021,
    url: 'https://doi.org/10.1007/s12603-021-1665-8',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'consensus',
    pmid: '34409961',
    pmcid: 'PMC12369211',
  },
  csep_youth_2008: {
    authors: 'Behm D.G., Faigenbaum A.D., Falk B., Klentrou P.',
    title:
      'Canadian Society for Exercise Physiology position paper: resistance training in children and adolescents',
    publication: 'Applied Physiology, Nutrition, and Metabolism',
    year: 2008,
    url: 'https://doi.org/10.1139/H08-020',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'position_stand',
    pmid: '18461111',
    pmcid: null,
  },
  issn_timing_2017: {
    authors: 'Kerksick C.M. et al.',
    title: 'International Society of Sports Nutrition position stand: nutrient timing',
    publication: 'Journal of the International Society of Sports Nutrition',
    year: 2017,
    url: 'https://doi.org/10.1186/s12970-017-0189-4',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'position_stand',
    pmid: '28919842',
    pmcid: 'PMC5596471',
  },
  issn_creatine_2017: {
    authors: 'Kreider R.B. et al.',
    title:
      'International Society of Sports Nutrition position stand: safety and efficacy of creatine supplementation in exercise, sport, and medicine',
    publication: 'Journal of the International Society of Sports Nutrition',
    year: 2017,
    url: 'https://doi.org/10.1186/s12970-017-0173-z',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'position_stand',
    pmid: '28615996',
    pmcid: 'PMC5469049',
  },
  issn_caffeine_2021: {
    authors: 'Guest N.S. et al.',
    title:
      'International Society of Sports Nutrition position stand: caffeine and exercise performance',
    publication: 'Journal of the International Society of Sports Nutrition',
    year: 2021,
    url: 'https://doi.org/10.1186/s12970-020-00383-4',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'position_stand',
    pmid: '33388079',
    pmcid: 'PMC7777221',
  },
  acsm_fluid_2007: {
    authors: 'American College of Sports Medicine; Sawka M.N. et al.',
    title: 'Position stand: exercise and fluid replacement',
    publication: 'Medicine & Science in Sports & Exercise',
    year: 2007,
    url: 'https://doi.org/10.1249/mss.0b013e31802ca597',
    license: OWN_WORDS,
    licenseKind: 'own_words',
    evidence: 'position_stand',
    pmid: '17277604',
    pmcid: null,
  },
  issn_diets_2017: {
    authors: 'Aragon A.A. et al.',
    title: 'International Society of Sports Nutrition position stand: diets and body composition',
    publication: 'Journal of the International Society of Sports Nutrition',
    year: 2017,
    url: 'https://doi.org/10.1186/s12970-017-0174-y',
    license: CC_BY,
    licenseKind: 'open_access_cc_by_4',
    evidence: 'position_stand',
    pmid: '28630601',
    pmcid: 'PMC5470183',
  },
};

function v1Sources(): Record<GuidelineSourceId, KnowledgeSource> {
  const entries = (Object.keys(V1_EXTRA) as GuidelineSourceId[]).map(
    (id) => [id, { ...GUIDELINE_SOURCES[id], ...V1_EXTRA[id] }] as const,
  );
  return Object.fromEntries(entries) as Record<GuidelineSourceId, KnowledgeSource>;
}

export const KNOWLEDGE_SOURCES: Readonly<Record<KnowledgeSourceId, KnowledgeSource>> = {
  ...v1Sources(),
  ...NEW_SOURCES,
};

/** "Schoenfeld B.J., Ogborn D., Krieger J.W., 2017": the authors as cited, then the year. */
export function knowledgeCitation(id: KnowledgeSourceId): string {
  const source = KNOWLEDGE_SOURCES[id];
  return `${source.authors}, ${source.year}`;
}

/** The organisations among the authors, by the acronym they are known by. */
const ORGANISATIONS: readonly [prefix: string, short: string][] = [
  ['American College of Sports Medicine', 'ACSM'],
  ['EFSA', 'EFSA'],
  ['FAO/WHO/UNU', 'FAO/WHO/UNU'],
  ['World Health Organization', 'WHO'],
];

/**
 * "Schoenfeld 2017", "ACSM 2009": the first author's surname, or the organisation's acronym, and the
 * year (spec 030 AC10). Null for the app's own rules, which have no author to name.
 */
export function knowledgeShortName(id: KnowledgeSourceId): string | null {
  if (id === 'app_rules') return null;
  const source = KNOWLEDGE_SOURCES[id];
  const organisation = ORGANISATIONS.find(([prefix]) => source.authors.startsWith(prefix));
  const name = organisation ? organisation[1] : (source.authors.split(' ')[0] ?? source.authors);
  return `${name} ${source.year}`;
}
