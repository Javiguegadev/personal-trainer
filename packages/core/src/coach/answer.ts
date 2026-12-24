import {
  COACH_LIMITS,
  type AssistantAction,
  type AssistantCitation,
  type AssistantContext,
  type AssistantContextRef,
  type AssistantSignal,
  type CoachOption,
  type CoachReading,
  type SafetyFlag,
  type UserStats,
} from '@pt/contracts';
import {
  allSignals,
  checkGroundedSentence,
  citedContextRefs,
  refusedAnswer,
  replyBeforeText,
  replyBuilder,
  topicRefusal,
  type AnswerRefusal,
  type AssistantReplyResult,
} from '../assistant/answer';
import { numbersInText, numbersInValue } from '../assistant/numbers';
import { createSentenceReleaser, type AnswerReleaser } from '../assistant/stream';
import { isPassageWithheld, knowledgePassage, type KnowledgePassage } from '../knowledge/corpus';
import { numbersOfPassages } from '../knowledge/numbers';
import type { CoachExercise } from './exercises';
import { coachDietaryRules, type CoachDietaryPrefs, type CoachFood } from './foods';
import {
  coachProseRules,
  easesTrainingOnly,
  namesUnsafeFood,
  prescribesAmount,
  restrictsEnergy,
  supplementRefusal,
} from './text';

/**
 * The checks of a coach answer (spec 033 AC11–AC14), on top of the assistant's: the same fixed and safety
 * replies, then an answer that may only cite what its tools returned in this request.
 */

/** What the tools returned in one request, kept by the API as it answers each call. */
export interface CoachReads {
  passageIds: ReadonlySet<string>;
  stats: readonly UserStats[];
  /** By the short ref the model saw (`f1`, `e1`). */
  foods: ReadonlyMap<string, CoachFood>;
  exercises: ReadonlyMap<string, CoachExercise>;
}

/** Everything about the person the checks need; from the API, never from the model. */
export interface CoachCheckInput {
  context: AssistantContext;
  flags: readonly SafetyFlag[];
  prefs: CoachDietaryPrefs | null;
  reads: CoachReads;
}

/** The model's reading without its text: what it writes first. */
export type CoachReadingHeader = Omit<CoachReading, 'text' | 'language'>;

/**
 * Loads the ACSM recommends to healthy adults, up to the maximum: a minor has the youth passages
 * (g-youth-02: 8 to 15 repetitions, supervised). For the professional review.
 */
const ADULT_LOAD_PASSAGES: readonly string[] = [
  'g-resistance-03',
  'g-volume-04',
  'g-intensity-03',
  'g-intensity-04',
];
const adultLoads = (passage: KnowledgePassage, flags: readonly SafetyFlag[]) =>
  flags.includes('teen_limited') && ADULT_LOAD_PASSAGES.includes(passage.id);

/** "The higher the body fat, the larger the deficit can be": the app sets the deficit, with its own cap. */
const LARGER_DEFICIT_PASSAGE = 'g-bodycomp-01';

/** Whether the coach may read and cite a passage: `get_guideline` leaves the others out. */
export function coachPassageAllowed(
  passage: KnowledgePassage,
  input: Pick<CoachCheckInput, 'context' | 'flags'>,
): boolean {
  return (
    passage.id !== LARGER_DEFICIT_PASSAGE &&
    !isPassageWithheld(passage, input.flags) &&
    !adultLoads(passage, input.flags) &&
    topicRefusal([passage], [], input.context) === null
  );
}

export interface CoachCited {
  passages: KnowledgePassage[];
  citations: AssistantCitation[];
  contextRefs: AssistantContextRef[];
  foods: CoachFood[];
  exercises: CoachExercise[];
}

export type CoachCitationCheck =
  { ok: true; cited: CoachCited } | { ok: false; reason: AnswerRefusal };

/** The values of the refs, without repeats; null when a tool did not return one. */
function resolve<T extends { id: string }>(
  refs: readonly string[],
  read: ReadonlyMap<string, T>,
): T[] | null {
  const out = new Map<string, T>();
  for (const ref of refs) {
    const value = read.get(ref);
    if (!value) return null;
    out.set(value.id, value);
  }
  return [...out.values()];
}

/**
 * The checks before the text (AC12, AC13): every passage, food and exercise was returned by a tool in
 * this request, every part of the data was read, one source is not a memory, and the passages suit the
 * person.
 */
export function checkCoachCitations(
  reading: Pick<CoachReading, 'passageIds' | 'contextRefs' | 'foodRefs' | 'exerciseRefs'>,
  input: CoachCheckInput,
): CoachCitationCheck {
  const { context, flags, reads } = input;
  const refuse = (reason: AnswerRefusal): CoachCitationCheck => ({ ok: false, reason });

  const passages: KnowledgePassage[] = [];
  for (const id of new Set(reading.passageIds)) {
    const passage = reads.passageIds.has(id) ? knowledgePassage(id) : undefined;
    if (!passage) return refuse('unknown_passage');
    passages.push(passage);
  }
  const contextRefs = citedContextRefs(reading.contextRefs, context, reads.stats.length > 0);
  if (contextRefs === null) return refuse('unknown_context_ref');
  const foods = resolve(reading.foodRefs, reads.foods);
  if (foods === null) return refuse('unknown_food');
  const exercises = resolve(reading.exerciseRefs, reads.exercises);
  if (exercises === null) return refuse('unknown_exercise');
  if (foods.length > COACH_LIMITS.optionsMax || exercises.length > COACH_LIMITS.optionsMax) {
    return refuse('too_many_options');
  }
  const sources = passages.length + foods.length + exercises.length;
  if (sources === 0 && contextRefs.every((ref) => ref === 'memory')) return refuse('no_citation');

  const topic = topicRefusal(passages, contextRefs, context);
  if (topic) return refuse(topic);
  if (passages.some((p) => adultLoads(p, flags))) return refuse('age_scope');
  if (passages.some((p) => p.id === LARGER_DEFICIT_PASSAGE || isPassageWithheld(p, flags))) {
    return refuse('protected_topic');
  }

  return {
    ok: true,
    cited: {
      passages,
      citations: passages.map((p) => ({ passageId: p.id, sourceId: p.sourceId })),
      contextRefs,
      foods,
      exercises,
    },
  };
}

/** The numbers of a stats result, and how many weeks it has: "en estas 8 semanas". */
const statsNumbers = (stats: UserStats): number[] => [...numbersInValue(stats), stats.weeks.length];

/** A food's values as they are and rounded, and the 100 g or ml they are for. */
const foodNumbers = (food: CoachFood): number[] => {
  const { name, per100, serving } = food;
  return numbersInValue({ name, per100, serving })
    .flatMap((n) => [n, Math.round(n)])
    .concat(100);
};

const citesSupplement = (cited: CoachCited) =>
  cited.passages.some((p) => p.topic === 'supplements');

/** The number that opens a line of a short list ("2. Lentejas") says nothing about the person. */
const LIST_NUMBER = /^(\s*)[1-9][.)](?=\s)/;

/**
 * The check of each sentence of an answer with these citations (AC12): the assistant's, with the
 * numbers of the cited sources and of every stats result read, plus the foods, supplements and amounts
 * the coach may not name. Null when it passes.
 */
export function coachSentenceCheck(
  input: CoachCheckInput,
  cited: CoachCited,
): (sentence: string) => AnswerRefusal | null {
  const { context, prefs, reads } = input;
  const names = [...cited.foods, ...cited.exercises].map((option) => option.name);
  const numbers = [
    ...(numbersOfPassages(cited.passages.map((p) => p.id)) ?? []),
    ...reads.stats.flatMap(statsNumbers),
    ...cited.foods.flatMap(foodNumbers),
    ...cited.exercises.flatMap((e) => numbersInText(e.name)),
    cited.foods.length,
    cited.exercises.length,
  ];
  const rules = prefs && coachProseRules(coachDietaryRules(prefs));
  const { limits } = context.profile;
  return (sentence) => {
    const text = sentence.replace(LIST_NUMBER, '$1');
    const refusal = checkGroundedSentence(text, context, numbers, {
      aboutLoads: easesTrainingOnly(text),
    });
    if (refusal) return refusal;
    if (restrictsEnergy(text, context.locale, limits)) return 'blocked_term';
    if (namesUnsafeFood(text, rules, context.locale, names)) return 'unsafe_food';
    const supplement = supplementRefusal(text, {
      cited: citesSupplement(cited),
      limits,
      citedNames: names,
    });
    if (supplement) return supplement;
    return prescribesAmount(text, context.locale, names) ? 'prescription' : null;
  };
}

export const checkCoachSentence = (
  sentence: string,
  input: CoachCheckInput,
  cited: CoachCited,
): AnswerRefusal | null => coachSentenceCheck(input, cited)(sentence);

/** Releases a streamed coach answer sentence by sentence, up to 1,200 characters (AC12). */
export const createCoachReleaser = (input: CoachCheckInput, cited: CoachCited): AnswerReleaser =>
  createSentenceReleaser(coachSentenceCheck(input, cited), COACH_LIMITS.answerMax);

// ── The button to the screen that does it (AC14) ─────────────────────────────────────────────────

/** What the person's plan and flags offer, worked out by the API. */
export interface CoachScreens {
  menu: boolean;
  program: boolean;
  adaptation: boolean;
  /** A linked trainer decides the training (spec 022): its changes go to that person. */
  linkedTrainer: boolean;
}

/** The button for what the person wants done; none when it is not offered to them. */
export function coachActions(goTo: CoachReading['goTo'], screens: CoachScreens): AssistantAction[] {
  const training = !screens.linkedTrainer;
  switch (goTo) {
    case 'menu':
      return screens.menu ? ['open_menu'] : [];
    case 'program':
      return screens.program && training ? ['open_program'] : [];
    case 'routine':
      return training ? ['open_routine'] : [];
    case 'adaptation':
      return screens.adaptation && training ? ['open_adaptation'] : [];
    case 'profile':
      return ['open_profile'];
    case null:
      return [];
  }
}

// ── The reply (AC11) ─────────────────────────────────────────────────────────────────────────────

export interface CoachReplyInput extends CoachCheckInput {
  /** `assistantSafetySignals` of the question, found before any model call. */
  questionSignals: readonly AssistantSignal[];
  header: CoachReadingHeader;
  screens: CoachScreens;
}

export interface CoachReplyResult extends AssistantReplyResult {
  /** The chips of the reply (AC16); empty unless it is an answer. */
  foods: CoachOption[];
  exercises: CoachOption[];
}

export type CoachReplyStart =
  { stream: false; result: CoachReplyResult } | { stream: true; cited: CoachCited };

const withoutOptions = (result: AssistantReplyResult): CoachReplyResult => ({
  ...result,
  foods: [],
  exercises: [],
});

const option = ({ id, name }: CoachOption): CoachOption => ({ id, name });

/**
 * What to do once the model wrote everything but the text: the fixed and safety replies of spec 015, a
 * refused answer, or an answer to stream.
 */
export function coachReplyStart(input: CoachReplyInput): CoachReplyStart {
  const { header, context } = input;
  const signals = allSignals(input.questionSignals, header);
  const build = replyBuilder(signals, context);
  const actions = coachActions(header.goTo, input.screens);
  const fixed = replyBeforeText(build, signals, header, actions);
  if (fixed) return { stream: false, result: withoutOptions(fixed) };
  const check = checkCoachCitations(header, input);
  return check.ok
    ? { stream: true, cited: check.cited }
    : { stream: false, result: withoutOptions(refusedAnswer(build, check.reason)) };
}

/** The reply that ends a streamed answer: as the assistant's, plus the caution, button and chips. */
export function coachStreamedReply(
  input: CoachReplyInput & {
    cited: CoachCited;
    /** Every sentence released so far. */
    shown: string;
    /** Why the answer stopped; null when it ended normally. */
    refusal: AnswerRefusal | null;
  },
): CoachReplyResult {
  const { cited, header, refusal } = input;
  const build = replyBuilder(allSignals(input.questionSignals, header), input.context);
  const text = input.shown.trim();
  if (text === '') {
    return withoutOptions(build('not_grounded', { refusal: refusal ?? 'empty' }));
  }
  return {
    ...build('answer', {
      text,
      citations: cited.citations,
      contextRefs: cited.contextRefs,
      actions: coachActions(header.goTo, input.screens),
      caution: citesSupplement(cited),
      ...(refusal ? { refusal, incomplete: true } : {}),
    }),
    foods: cited.foods.map(option),
    exercises: cited.exercises.map(option),
  };
}
