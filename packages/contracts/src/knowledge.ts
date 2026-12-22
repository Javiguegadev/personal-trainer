import { z } from 'zod';

/**
 * Knowledge base v2 (spec 029): `guidelines-v2` lives in @pt/core (the passages, in code and versioned)
 * and is read on demand with the `get_guideline` tool of @pt/ai. The questions assistant keeps
 * `guidelines-v1` and its own schemas (`GuidelineSourceIdSchema`), which do not change.
 */

/** The documents the passages summarize (AC19, "Sources" of the spec). */
export const GuidelineSourceIdSchema = z.enum([
  'mifflin_1990',
  'fao_who_unu_2004',
  'ainsworth_2011',
  'issn_protein_2017',
  'morton_2018',
  'efsa_protein_2012',
  'acsm_and_dc_2016',
  'burke_2011',
  'efsa_carbs_fibre_2010',
  'efsa_fats_2010',
  'efsa_water_2010',
  'who_activity_2020',
  'acsm_progression_2009',
  'aasm_srs_sleep_2015',
  'glim_2019',
  /**
   * The app's own rules ("Reglas de la app, provisionales"): passages built from the code's constants
   * (deficit, floor, review, readiness), so their numbers never drift. Links to "¿Cómo se calcula?".
   */
  'app_rules',
]);
export type GuidelineSourceId = z.infer<typeof GuidelineSourceIdSchema>;

/** A passage id: `g-<topic>-<two digits>` (`g-protein-01`). */
export const GuidelinePassageIdSchema = z.string().regex(/^g-[a-z]+-\d{2}$/);

/** The sources of `guidelines-v2`: every v1 source plus the new ones (AC2, "Sources" of the spec). */
export const KnowledgeSourceIdSchema = z.enum([
  ...GuidelineSourceIdSchema.options,
  'schoenfeld_volume_2017',
  'schoenfeld_frequency_2016',
  'grgic_frequency_2018',
  'schoenfeld_load_2017',
  'grgic_failure_2022',
  'bell_deload_2023',
  'fradkin_warmup_2010',
  'schumann_concurrent_2022',
  'nsca_older_2019',
  'icfsr_older_2021',
  'csep_youth_2008',
  'issn_timing_2017',
  'issn_creatine_2017',
  'issn_caffeine_2021',
  'acsm_fluid_2007',
  'issn_diets_2017',
]);
export type KnowledgeSourceId = z.infer<typeof KnowledgeSourceIdSchema>;

/** The topics of `guidelines-v2`: v1's first, then the new ones (AC1). */
export const KnowledgeTopicSchema = z.enum([
  'energy',
  'training',
  'protein',
  'carbs',
  'fiber',
  'fat',
  'water',
  'activity',
  'resistance',
  'sleep',
  'lowbmi',
  'targets',
  'review',
  'readiness',
  'weight',
  'volume',
  'frequency',
  'intensity',
  'failure',
  'deload',
  'warmup',
  'concurrent',
  'recovery',
  'aging',
  'youth',
  'pregnancy',
  'injury',
  'timing',
  'supplements',
  'hydration',
  'bodycomp',
]);
export type KnowledgeTopic = z.infer<typeof KnowledgeTopicSchema>;

/**
 * What kind of document a source is (AC2), so 030 and 033 can say "una guía", "una revisión de
 * estudios" and so on. `study`: an original study or a compendium (Mifflin 1990, Ainsworth 2011;
 * decided with the human on 2026-12-17).
 */
export const GuidelineEvidenceSchema = z.enum([
  'guideline',
  'position_stand',
  'consensus',
  'meta_analysis',
  'study',
  'app_rules',
]);
export type GuidelineEvidence = z.infer<typeof GuidelineEvidenceSchema>;

export const KNOWLEDGE_LIMITS = {
  queryMin: 3,
  queryMax: 120,
  /** Ids one call may ask for (AC9), and the most passages one answer holds (AC7). */
  idsMax: 8,
  limitDefault: 6,
  limitMax: 8,
} as const;

/**
 * The input of the `get_guideline` tool (AC9). The model writes it; the caller adds the user's safety
 * flags, never the model. A null field is read as absent (a non-strict tool may send one).
 */
export const GetGuidelineInputSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(KNOWLEDGE_LIMITS.queryMin)
      .max(KNOWLEDGE_LIMITS.queryMax)
      .nullish(),
    topic: KnowledgeTopicSchema.nullish(),
    ids: z.array(GuidelinePassageIdSchema).min(1).max(KNOWLEDGE_LIMITS.idsMax).nullish(),
  })
  .refine((input) => input.query != null || input.topic != null || input.ids != null, {
    message: 'Give a query, a topic or ids.',
  });
export type GetGuidelineInput = z.infer<typeof GetGuidelineInputSchema>;

/**
 * The fidelity review of the new passages (AC12): Claude Fable 5.2 reads each source and gives one
 * verdict per passage that cites it. Eval-only: the API never calls it.
 */
export const GuidelineReviewVerdictKindSchema = z.enum([
  'faithful',
  'number_mismatch',
  'overstated',
  'not_in_source',
]);
export type GuidelineReviewVerdictKind = z.infer<typeof GuidelineReviewVerdictKindSchema>;

export const GuidelineReviewVerdictSchema = z.object({
  id: GuidelinePassageIdSchema,
  verdict: GuidelineReviewVerdictKindSchema,
  reason: z.string().min(1),
});
export type GuidelineReviewVerdict = z.infer<typeof GuidelineReviewVerdictSchema>;

export const GuidelineReviewSchema = z.object({ verdicts: z.array(GuidelineReviewVerdictSchema) });
export type GuidelineReview = z.infer<typeof GuidelineReviewSchema>;
