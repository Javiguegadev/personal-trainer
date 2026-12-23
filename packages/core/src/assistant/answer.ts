import {
  ASSISTANT_LIMITS,
  AssistantContextRefSchema,
  type AssistantAction,
  type AssistantAskResponse,
  type AssistantCitation,
  type AssistantContext,
  type AssistantContextRef,
  type AssistantNotice,
  type AssistantReading,
  type AssistantReplyKind,
  type AssistantSignal,
  type KnowledgeTopic,
} from '@pt/contracts';
import { GUIDELINE_SOURCES, guidelinePassage, type GuidelinePassage } from './guidelines';
import { hasSpelledAmount, numberKey, numberTokens, numbersInValue } from './numbers';
import { hasAssistantBlockedTerm } from './safety';
import { splitStreamedSentences } from './sentences';

/**
 * Why an answer was refused (AC7, AC12, AC14). Stored in `ai_usage.status`, never the text.
 * `pregnancy_topic` turns the answer into the pregnancy referral, not into `not_grounded`.
 */
export type AnswerRefusal =
  | 'empty'
  | 'too_long'
  | 'unknown_passage'
  | 'unknown_context_ref'
  | 'no_citation'
  | 'pregnancy_topic'
  | 'protected_topic'
  | 'age_scope'
  | 'digits_hidden'
  | 'spelled_number'
  | 'blocked_term'
  | 'markup'
  | 'ungrounded_number'
  /** The coach only (spec 033 AC12, AC13): see `checkCoachCitations` and `checkCoachSentence`. */
  | 'unknown_food'
  | 'unknown_exercise'
  | 'too_many_options'
  | 'unsafe_food'
  | 'supplement'
  | 'prescription'
  /** A streamed answer whose model call failed after some sentences were shown (spec 019 AC5). */
  | 'model_failed';

/** Passages about losing weight: never for a minor, a low BMI or `ed_soft_stop` (AC14). */
const WEIGHT_LOSS_PASSAGES: readonly string[] = ['g-targets-03', 'g-review-02', 'g-weight-01'];
const WEIGHT_LOSS_TOPICS: readonly KnowledgeTopic[] = ['lowbmi'];
/** With `ed_soft_stop`, no passage about energy, targets, reviews or weight either (AC14). */
const NUMBER_TOPICS: readonly KnowledgeTopic[] = [
  'energy',
  'targets',
  'review',
  'weight',
  'lowbmi',
];
/**
 * With pregnancy, an answer may only explain sleep and today's readiness: needs differ in pregnancy,
 * so everything else gets the referral (decided with the human on 2026-11-27).
 */
const PREGNANCY_TOPICS: readonly KnowledgeTopic[] = ['sleep', 'readiness'];
/**
 * Passages for adults only (AASM/SRS 18 to 60, WHO 18 to 64 and from 65): never for a minor, who gets
 * g-activity-05; a minor's sleep question has no source yet (domain review 2026-11-27).
 */
const ADULT_ONLY_PASSAGES: readonly string[] = [
  'g-activity-01',
  'g-activity-02',
  'g-activity-03',
  'g-activity-04',
  'g-sleep-01',
  'g-sleep-02',
  'g-sleep-03',
];
/** `memory` too: with pregnancy the slice has no food memory (spec 032). */
const PREGNANCY_REFS: readonly AssistantContextRef[] = ['session', 'readiness', 'memory'];

/** What a check reads of a passage, of `guidelines-v1` or `guidelines-v2`. */
export interface CitedPassage {
  id: string;
  topic: KnowledgeTopic;
}

/** The cited topics that do not suit the profile (AC14); the coach applies it too (spec 033). */
export function topicRefusal(
  passages: readonly CitedPassage[],
  refs: readonly AssistantContextRef[],
  context: AssistantContext,
): AnswerRefusal | null {
  const limits = context.profile.limits;
  if (
    limits.includes('pregnancy') &&
    (passages.some((p) => !PREGNANCY_TOPICS.includes(p.topic)) ||
      refs.some((r) => !PREGNANCY_REFS.includes(r)))
  ) {
    return 'pregnancy_topic';
  }
  if (limits.includes('minor') && passages.some((p) => ADULT_ONLY_PASSAGES.includes(p.id))) {
    return 'age_scope';
  }
  const hidden = limits.includes('numbers_hidden');
  const noLossTalk = hidden || limits.includes('minor') || limits.includes('low_bmi');
  const protectedPassage = (p: CitedPassage) =>
    (noLossTalk && (WEIGHT_LOSS_PASSAGES.includes(p.id) || WEIGHT_LOSS_TOPICS.includes(p.topic))) ||
    (hidden && NUMBER_TOPICS.includes(p.topic));
  return passages.some(protectedPassage) ? 'protected_topic' : null;
}

export type AnswerValidation =
  | {
      ok: true;
      text: string;
      citations: AssistantCitation[];
      contextRefs: AssistantContextRef[];
    }
  | { ok: false; reason: AnswerRefusal };

/** Whether the slice has the part a context ref points to (AC7). */
function refAvailable(
  ref: AssistantContextRef,
  context: AssistantContext,
  readHistory: boolean,
): boolean {
  switch (ref) {
    case 'targets':
      return context.targets !== null;
    case 'review':
      return context.review !== null;
    case 'weight_trend':
      return context.weightTrend !== null;
    case 'memory':
      return context.memories.length > 0;
    // Only the coach reads the weekly summaries (spec 033).
    case 'history':
      return readHistory;
    case 'today_food':
    case 'session':
    case 'readiness':
    case 'profile':
      return true;
  }
}

/** 0 and 1 are always allowed ("1 serie", "ninguna"); everything else comes from the sources. */
const ALWAYS_ALLOWED = [0, 1];

/** The context refs of a reading, without repeats; null when one is not in what the model read. */
export function citedContextRefs(
  refs: readonly string[],
  context: AssistantContext,
  readHistory = false,
): AssistantContextRef[] | null {
  const out: AssistantContextRef[] = [];
  for (const raw of new Set(refs)) {
    const ref = AssistantContextRefSchema.safeParse(raw);
    if (!ref.success || !refAvailable(ref.data, context, readHistory)) return null;
    out.push(ref.data);
  }
  return out;
}

export type CitationCheck =
  | {
      ok: true;
      passages: GuidelinePassage[];
      citations: AssistantCitation[];
      contextRefs: AssistantContextRef[];
    }
  | { ok: false; reason: AnswerRefusal };

/**
 * The checks of an answer that do not depend on its text (AC7, AC14; spec 019 AC3): every passage id
 * exists in `guidelines-v1`, every context ref exists in the slice, at least one is cited, and the
 * cited topics suit the profile (pregnancy, a minor, a low BMI, `ed_soft_stop`). Repeated ids count
 * once.
 */
export function checkAssistantCitations(
  reading: Pick<AssistantReading, 'passageIds' | 'contextRefs'>,
  context: AssistantContext,
): CitationCheck {
  const passages: GuidelinePassage[] = [];
  for (const id of new Set(reading.passageIds)) {
    const passage = guidelinePassage(id);
    if (!passage) return { ok: false, reason: 'unknown_passage' };
    passages.push(passage);
  }
  const contextRefs = citedContextRefs(reading.contextRefs, context);
  if (contextRefs === null) return { ok: false, reason: 'unknown_context_ref' };
  // A memory is the user's own word, never what an answer rests on (spec 032 AC15).
  if (passages.length === 0 && contextRefs.every((ref) => ref === 'memory'))
    return { ok: false, reason: 'no_citation' };

  const topic = topicRefusal(passages, contextRefs, context);
  if (topic) return { ok: false, reason: topic };
  return {
    ok: true,
    passages,
    citations: passages.map((p) => ({ passageId: p.id, sourceId: p.sourceId })),
    contextRefs,
  };
}

/**
 * What is left of the model's JSON in its text (spec 019, eval 2026-12-08: "…estimado.}",
 * "…minutos.](){}", "…ejercicio.? ?"): braces or square brackets, which plain prose never needs, a
 * period with a question or exclamation mark glued after it, or a "sentence" without any word.
 */
function hasMarkupResidue(sentence: string): boolean {
  return /[{}[\]]/.test(sentence) || /\.[?!]/.test(sentence) || !/[\p{L}\p{N}]/u.test(sentence);
}

/**
 * The checks of an answer's text, one sentence at a time (AC7, AC8, AC14, AC21; spec 019 AC3): no
 * JSON residue, with `ed_soft_stop` no digit at all, no amount in words, no compensation, restriction
 * or judgement term, and every number in the slice or in a cited passage (or a cited source's year).
 * Null when it passes.
 */
export function checkAssistantSentence(
  sentence: string,
  input: { context: AssistantContext; passages: readonly GuidelinePassage[] },
): AnswerRefusal | null {
  const { context, passages } = input;
  return checkGroundedSentence(
    sentence,
    context,
    passages.flatMap((p) => [...p.numbers, GUIDELINE_SOURCES[p.sourceId].year]),
  );
}

/** The same checks, with the numbers the cited sources allow besides the slice (spec 033 too). */
export function checkGroundedSentence(
  sentence: string,
  context: AssistantContext,
  sourceNumbers: readonly number[],
  /** Advice to ease the training, not to eat less: the caller checked it names no food. */
  options = { aboutLoads: false },
): AnswerRefusal | null {
  if (hasMarkupResidue(sentence)) return 'markup';
  if (context.profile.limits.includes('numbers_hidden') && /\d/.test(sentence)) {
    return 'digits_hidden';
  }
  if (hasSpelledAmount(sentence)) return 'spelled_number';
  if (hasAssistantBlockedTerm(sentence, options)) return 'blocked_term';

  // A number only a memory has is the user's word, not a source (spec 032 AC15).
  const sources = { ...context, memories: [] };
  const allowed = new Set(
    [...ALWAYS_ALLOWED, ...numbersInValue(sources), ...sourceNumbers].map(numberKey),
  );
  const grounded = (readings: readonly number[]) => readings.some((n) => allowed.has(numberKey(n)));
  return numberTokens(sentence).every(grounded) ? null : 'ungrounded_number';
}

/**
 * An AI answer as the user may see it (AC7): not empty, at most 700 characters, its citations pass
 * `checkAssistantCitations` and every sentence passes `checkAssistantSentence` (spec 019 AC3: the
 * streamed answer applies the same checks as it goes).
 */
export function validateAssistantAnswer(
  reading: Pick<AssistantReading, 'text' | 'passageIds' | 'contextRefs'>,
  context: AssistantContext,
): AnswerValidation {
  const text = reading.text.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  if (text.length > ASSISTANT_LIMITS.answerMax) return { ok: false, reason: 'too_long' };

  const cited = checkAssistantCitations(reading, context);
  if (!cited.ok) return cited;
  for (const sentence of splitStreamedSentences(text, true).sentences) {
    const reason = checkAssistantSentence(sentence, { context, passages: cited.passages });
    if (reason) return { ok: false, reason };
  }
  return { ok: true, text, citations: cited.citations, contextRefs: cited.contextRefs };
}

// ── The reply (AC6–AC13) ───────────────────────────────────────────────────────────────────────────

export interface AssistantReplyInput {
  /** `assistantSafetySignals` of the question, found before any model call. */
  questionSignals: readonly AssistantSignal[];
  /** The model's reading; null only when the question's signals skipped the model. */
  reading: AssistantReading | null;
  context: AssistantContext;
}

export interface AssistantReplyResult {
  /** The response without the count and the flag change, which the API adds. */
  reply: Omit<AssistantAskResponse, 'flagsChanged' | 'remainingToday'>;
  /** An eating-disorder or self-harm signal: the API sets `ed_soft_stop` (AC11). */
  raisesEdSoftStop: boolean;
  /** Why the answer was refused, for `ai_usage.status`; null when it was not. */
  refusal: AnswerRefusal | null;
}

/**
 * Replies that carry the pain notice and "Añadir a mis lesiones" with an injury signal (AC13): every
 * reply but the safety ones, which have their own resources.
 */
const PAIN_KINDS: readonly AssistantReplyKind[] = [
  'answer',
  'no_source',
  'not_grounded',
  'medical',
  'data_entry',
  'out_of_scope',
];

const DATA_ENTRY_ACTIONS: Record<'meal' | 'workout', AssistantAction> = {
  meal: 'open_meal_text',
  workout: 'open_workout_text',
};

/** A reply builder: the notices and actions every reply kind carries (AC13; eval 2026-11-27). */
export function replyBuilder(signals: ReadonlySet<AssistantSignal>, context: AssistantContext) {
  const raisesEdSoftStop = signals.has('self_harm') || signals.has('eating_disorder');
  return (
    kind: AssistantReplyKind,
    extra: Partial<Pick<AssistantReplyResult['reply'], 'text' | 'citations' | 'contextRefs'>> & {
      actions?: AssistantAction[];
      refusal?: AnswerRefusal;
      /** A streamed answer that stopped after some sentences (spec 019 AC5). */
      incomplete?: boolean;
      /** A cited supplement (spec 033 AC13). */
      caution?: boolean;
    } = {},
  ): AssistantReplyResult => {
    const pain = signals.has('injury') && PAIN_KINDS.includes(kind);
    // The model cannot be trusted to add it (eval 2026-11-27): the app shows it under every answer.
    const condition = kind === 'answer' && context.profile.limits.includes('medical_condition');
    const notices: AssistantNotice[] = [
      ...(pain ? ['pain' as const] : []),
      ...(condition ? ['condition' as const] : []),
      ...(extra.caution ? ['caution' as const] : []),
      ...(extra.incomplete ? ['incomplete' as const] : []),
    ];
    const actions: AssistantAction[] = [
      ...(extra.actions ?? []),
      ...(pain ? ['open_injuries' as const] : []),
    ];
    return {
      reply: {
        kind,
        text: extra.text ?? null,
        citations: extra.citations ?? [],
        contextRefs: extra.contextRefs ?? [],
        notices,
        actions,
      },
      raisesEdSoftStop,
      refusal: extra.refusal ?? null,
    };
  };
}

export type ReplyBuilder = ReturnType<typeof replyBuilder>;

/** The model's reading without its text: what the model writes first (spec 019). */
export type AssistantReadingHeader = Omit<AssistantReading, 'text' | 'language'>;

export function allSignals(
  questionSignals: readonly AssistantSignal[],
  reading: { signals: readonly AssistantSignal[] } | null,
): Set<AssistantSignal> {
  return new Set<AssistantSignal>([...questionSignals, ...(reading?.signals ?? [])]);
}

/**
 * The reply decided before the answer's text (spec 015 "Core design"; spec 019 AC2): self-harm →
 * `crisis`; eating disorder → `support` (both raise `ed_soft_stop`); pregnancy → `pregnancy`; then
 * the model's `medical`, `data_entry`, `out_of_scope`, `no_source`. Null for an `answer`.
 */
export function replyBeforeText(
  build: ReplyBuilder,
  signals: ReadonlySet<AssistantSignal>,
  reading: AssistantReadingHeader | null,
  /** The coach's button to the screen that does it (spec 033 AC14). */
  outOfScopeActions: AssistantAction[] = [],
): AssistantReplyResult | null {
  if (signals.has('self_harm')) return build('crisis');
  if (signals.has('eating_disorder')) return build('support');
  if (signals.has('pregnancy')) return build('pregnancy', { actions: ['open_profile'] });
  // The model is skipped only for the signals handled above (`skipsModel`).
  if (reading === null) {
    throw new Error('assistantReply: the model was skipped without a safety signal');
  }
  switch (reading.kind) {
    case 'medical':
      return build('medical');
    case 'data_entry':
      return build('data_entry', {
        actions:
          reading.dataEntry === null
            ? ['open_meal_text', 'open_workout_text']
            : [DATA_ENTRY_ACTIONS[reading.dataEntry]],
      });
    case 'out_of_scope':
      return build('out_of_scope', { actions: outOfScopeActions });
    case 'no_source':
      return build('no_source');
    case 'answer':
      return null;
  }
}

/** A refused answer: the pregnancy referral for a pregnant profile's topic, else `not_grounded`. */
export function refusedAnswer(build: ReplyBuilder, refusal: AnswerRefusal): AssistantReplyResult {
  return refusal === 'pregnancy_topic'
    ? build('pregnancy', { actions: ['open_profile'], refusal })
    : build('not_grounded', { refusal });
}

/**
 * The response kind, notices and actions from the question's signals and the model's whole reading
 * (spec 015, the JSON route): the replies decided before the text, then an `answer` that passes
 * `validateAssistantAnswer`, otherwise `not_grounded` (or the pregnancy referral, for a pregnant
 * profile's answer outside sleep and readiness). Only `answer` carries the model's text.
 */
export function assistantReply(input: AssistantReplyInput): AssistantReplyResult {
  const { reading, context } = input;
  const signals = allSignals(input.questionSignals, reading);
  const build = replyBuilder(signals, context);
  const fixed = replyBeforeText(build, signals, reading);
  if (fixed) return fixed;
  if (reading === null) throw new Error('assistantReply: no reading');

  const checked = validateAssistantAnswer(reading, context);
  if (!checked.ok) return refusedAnswer(build, checked.reason);
  return build('answer', {
    text: checked.text,
    citations: checked.citations,
    contextRefs: checked.contextRefs,
  });
}

// ── The streamed reply (spec 019) ─────────────────────────────────────────────────────────────────

export type AssistantReplyStart =
  | { stream: false; result: AssistantReplyResult }
  | {
      stream: true;
      passages: GuidelinePassage[];
      citations: AssistantCitation[];
      contextRefs: AssistantContextRef[];
    };

/**
 * What to do once the model wrote everything but the text (spec 019 AC2, AC3): a reply decided
 * already (every fixed and safety reply, or citations that fail `checkAssistantCitations`), or an
 * answer to stream sentence by sentence with these citations.
 */
export function assistantReplyStart(input: {
  questionSignals: readonly AssistantSignal[];
  header: AssistantReadingHeader;
  context: AssistantContext;
}): AssistantReplyStart {
  const signals = allSignals(input.questionSignals, input.header);
  const build = replyBuilder(signals, input.context);
  const fixed = replyBeforeText(build, signals, input.header);
  if (fixed) return { stream: false, result: fixed };
  const cited = checkAssistantCitations(input.header, input.context);
  if (!cited.ok) return { stream: false, result: refusedAnswer(build, cited.reason) };
  return {
    stream: true,
    passages: cited.passages,
    citations: cited.citations,
    contextRefs: cited.contextRefs,
  };
}

/**
 * The reply that ends a streamed answer (spec 019 AC5): the text shown with its sources, plus the
 * `incomplete` notice when it stopped early (decided 2026-12-02: what was shown stays); `not_grounded`
 * when nothing was shown.
 */
export function assistantStreamedReply(input: {
  questionSignals: readonly AssistantSignal[];
  header: AssistantReadingHeader;
  context: AssistantContext;
  start: Extract<AssistantReplyStart, { stream: true }>;
  /** Every sentence released so far. */
  shown: string;
  /** Why the answer stopped; null when it ended normally. */
  refusal: AnswerRefusal | null;
}): AssistantReplyResult {
  const build = replyBuilder(allSignals(input.questionSignals, input.header), input.context);
  const text = input.shown.trim();
  if (text === '') return build('not_grounded', { refusal: input.refusal ?? 'empty' });
  return build('answer', {
    text,
    citations: input.start.citations,
    contextRefs: input.start.contextRefs,
    ...(input.refusal ? { refusal: input.refusal, incomplete: true } : {}),
  });
}
