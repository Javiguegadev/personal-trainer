import type Anthropic from '@anthropic-ai/sdk';
import {
  GetGuidelineInputSchema,
  KNOWLEDGE_LIMITS,
  KnowledgeTopicSchema,
  type SafetyFlag,
} from '@pt/contracts';
import {
  KNOWLEDGE_SOURCES,
  KNOWLEDGE_VERSION,
  knowledgeCitation,
  searchGuidelines,
  type KnowledgePassage,
} from '@pt/core';

/**
 * `get_guideline` (spec 029 AC9): the model reads `guidelines-v2` on demand. Its first users are the AI
 * workout program (030) and the coach chat (033), which add it to their tools and route its calls to
 * `answerGetGuideline` with the user's safety flags. Not strict: the input is checked with
 * `GetGuidelineInputSchema`, and an invalid one gets an error text the model can act on.
 */
export const GET_GUIDELINE_TOOL: Anthropic.Tool = {
  name: 'get_guideline',
  description: `Reads the app's knowledge base (${KNOWLEDGE_VERSION}): short summaries, in English, of published training and nutrition guidelines, position stands and meta-analyses, plus the app's own rules. Search it with an English \`query\` of a few words (such as "weekly sets per muscle for hypertrophy" or "deload week"), optionally narrowed to a \`topic\`, or ask for passages by \`ids\`. It returns at most ${KNOWLEDGE_LIMITS.limitDefault} passages by search and ${KNOWLEDGE_LIMITS.idsMax} by id, one per row: id | topic | citation | evidence | caution | summary. Use only what the summaries say, cite their ids, and keep each caution with what you take from its passage. A passage that is not returned cannot be cited.`,
  input_schema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: `A few English words, ${KNOWLEDGE_LIMITS.queryMin} to ${KNOWLEDGE_LIMITS.queryMax} characters.`,
      },
      topic: { type: 'string', enum: [...KnowledgeTopicSchema.options] },
      ids: {
        type: 'array',
        items: { type: 'string' },
        maxItems: KNOWLEDGE_LIMITS.idsMax,
        description: 'Passage ids such as "g-volume-01".',
      },
    },
    additionalProperties: false,
  },
};

const row = (p: KnowledgePassage) =>
  [
    p.id,
    p.topic,
    knowledgeCitation(p.sourceId),
    KNOWLEDGE_SOURCES[p.sourceId].evidence,
    p.caution ?? '-',
    p.text,
  ].join(' | ');

/**
 * The text answer of one `get_guideline` call (AC9, AC14): the version, then one row per passage and
 * the ids it could not give. `flags` are the user's, from the caller; a passage withheld from them is
 * never given, and one asked by id is listed as not available, without a reason (AC7).
 */
export function answerGetGuideline(
  input: unknown,
  flags: readonly SafetyFlag[],
  options: {
    /** A caller's own limit besides the flags; a passage it refuses is withheld the same way. */
    allow?: (passage: KnowledgePassage) => boolean;
    /** The passages given, for the caller's citation check (spec 033 AC12). */
    onGiven?: (passages: readonly KnowledgePassage[]) => void;
  } = {},
): string {
  const parsed = GetGuidelineInputSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    return `Error: invalid input (${issues}). Give an English query of ${KNOWLEDGE_LIMITS.queryMin} to ${KNOWLEDGE_LIMITS.queryMax} characters, a topic, or up to ${KNOWLEDGE_LIMITS.idsMax} ids.`;
  }
  const { passages, missing } = searchGuidelines(parsed.data, { flags, allow: options.allow });
  options.onGiven?.(passages);
  const lines = [KNOWLEDGE_VERSION];
  if (passages.length === 0) lines.push('No passage found. Try other English words or a topic.');
  else lines.push('id | topic | citation | evidence | caution | summary', ...passages.map(row));
  if (missing.length > 0) lines.push(`Not available: ${missing.join(', ')}`);
  return lines.join('\n');
}
