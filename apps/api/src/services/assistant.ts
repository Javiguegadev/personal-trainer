import {
  AiUnavailableError,
  type AiUsage,
  type AskAssistant,
  type AssistantStreamResult,
  type StreamAssistant,
} from '@pt/ai';
import {
  WORKOUT_LIMITS,
  type AssistantAskRequest,
  type AssistantAskResponse,
  type AssistantContext,
  type AssistantThinking,
  type Profile,
} from '@pt/contracts';
import {
  USUAL_SLEEP,
  WEIGHT_TREND_RULES,
  addDays,
  assistantBreakdown,
  assistantContext,
  assistantReply,
  assistantReplyStart,
  assistantStreamedReply,
  createAnswerReleaser,
  assistantSafetySignals,
  latestPerDay,
  skipsModel,
  targetsOnly,
  todayTraining,
  usualSleep,
  type AnswerRefusal,
  type AnswerReleaser,
  type AssistantReadingHeader,
  type AssistantReplyStart,
  type AssistantReplyResult,
} from '@pt/core';
import type { AiUsageRecord, AuthUser, Deps, MeRecord } from '../deps';
import { recordAiCall, recordAiFailure } from './ai-budget';
import { raiseEdSoftStop } from './safety';
import { dailyCap } from './entitlements';
import { memoryNotes } from './memory';
import { effectiveMe } from './targets';

/** One question answered, before the API adds the flag change and the count (spec 015). */
export interface AssistantAnswer {
  reply: AssistantReplyResult['reply'];
  /** An eating-disorder or self-harm signal: the API sets `ed_soft_stop` (AC11). */
  raisesEdSoftStop: boolean;
  /**
   * The model call to record in `ai_usage`; null when the question's own safety terms skipped the model,
   * so there is nothing to record and the question does not count (AC10, AC15).
   */
  usage: AiUsage | null;
  /** Why the model's answer was refused (AC7), for `ai_usage.status`; null when it was not. */
  refusal: AnswerRefusal | null;
}

/**
 * What the model is asked. `thinking` is `off` only for an account on `ASSISTANT_LAB_EMAILS` (spec 019
 * AC14: the route decides); absent, the evaluated mode.
 */
export type QuestionInput = Pick<AssistantAskRequest, 'question' | 'history' | 'topic'> & {
  thinking?: AssistantThinking;
};

/**
 * The questions pipeline (spec 015 AC5–AC14): the question's own safety terms first (eating disorder,
 * self-harm and pregnancy skip the model), then the model's reading, then `assistantReply` in @pt/core,
 * which validates an answer and turns every other kind into a fixed reply. Throws `AiUnavailableError`
 * from the model call (503 `ai_unavailable`, not counted). The eval runs this same function.
 */
export async function answerAssistantQuestion(
  ask: AskAssistant,
  context: AssistantContext,
  request: QuestionInput,
): Promise<AssistantAnswer> {
  const questionSignals = assistantSafetySignals(request.question);
  if (skipsModel(questionSignals)) {
    const result = assistantReply({ questionSignals, reading: null, context });
    return { ...result, usage: null };
  }
  const { reading, usage } = await ask({
    context,
    history: request.history,
    topic: request.topic,
    question: request.question,
    thinking: request.thinking,
  });
  return { ...assistantReply({ questionSignals, reading, context }), usage };
}

/** A streamed question (spec 019): the answer plus when its first sentence left. */
export interface AssistantStreamedAnswer extends AssistantAnswer {
  /** Milliseconds from the call to the first sentence; null when no sentence was sent. */
  firstSentenceMs: number | null;
}

/** What a streamed question knows so far. */
interface StreamState {
  header: AssistantReadingHeader | null;
  start: AssistantReplyStart | null;
  releaser: AnswerReleaser | null;
  refusal: AnswerRefusal | null;
  firstSentenceMs: number | null;
}

/**
 * The questions pipeline, streamed (spec 019 AC2–AC5): the question's own safety terms first, as
 * `answerAssistantQuestion`; then the model's reading as it is written. Once its facts are complete
 * (kind, signals, citations), `assistantReplyStart` decides every fixed and safety reply and the model
 * is stopped; an answer is released sentence by sentence through `onSentence`, each one checked. A
 * sentence that fails, or the model failing after some sentences, ends the answer with what was shown
 * and the `incomplete` notice; the model failing before any sentence throws `AiUnavailableError` (503,
 * not counted). The eval runs this same function.
 */
export async function streamAssistantQuestion(
  stream: StreamAssistant,
  context: AssistantContext,
  request: QuestionInput,
  onSentence: (sentence: string) => void,
  now: () => number = Date.now,
): Promise<AssistantStreamedAnswer> {
  const questionSignals = assistantSafetySignals(request.question);
  if (skipsModel(questionSignals)) {
    const result = assistantReply({ questionSignals, reading: null, context });
    return { ...result, usage: null, firstSentenceMs: null };
  }

  const startedAt = now();
  const controller = new AbortController();
  const state: StreamState = {
    header: null,
    start: null,
    releaser: null,
    refusal: null,
    firstSentenceMs: null,
  };

  const release = (text: string, final: boolean) => {
    if (!state.releaser || state.refusal) return;
    const out = state.releaser.push(text, final);
    for (const sentence of out.sentences) {
      state.firstSentenceMs ??= now() - startedAt;
      onSentence(sentence);
    }
    if (out.refusal) {
      state.refusal = out.refusal;
      controller.abort();
    }
  };
  const begin = (facts: AssistantReadingHeader) => {
    state.header = facts;
    state.start = assistantReplyStart({ questionSignals, header: facts, context });
    if (state.start.stream) {
      state.releaser = createAnswerReleaser({ context, passages: state.start.passages });
    } else {
      controller.abort();
    }
  };
  const finish = (usage: AiUsage, refusal: AnswerRefusal | null): AssistantStreamedAnswer => {
    const { header, start, releaser, firstSentenceMs } = state;
    if (!header || !start) throw new Error('streamAssistantQuestion: no reading');
    if (!start.stream) return { ...start.result, usage, firstSentenceMs };
    const reply = assistantStreamedReply({
      questionSignals,
      header,
      context,
      start,
      shown: releaser?.shown ?? '',
      refusal,
    });
    return { ...reply, usage, firstSentenceMs };
  };

  let result: AssistantStreamResult;
  try {
    result = await stream(
      {
        context,
        history: request.history,
        topic: request.topic,
        question: request.question,
        thinking: request.thinking,
      },
      {
        signal: controller.signal,
        onPartial: (partial) => {
          if (!state.start && partial.header) begin(partial.header);
          if (state.start?.stream) release(partial.text, partial.textDone);
        },
      },
    );
  } catch (failure) {
    // Some sentences are on the screen: they stay, and the answer ends as incomplete (AC5).
    if (failure instanceof AiUnavailableError && state.releaser?.shown) {
      return finish(failure.usage, 'model_failed');
    }
    throw failure;
  }

  if (result.reading) {
    // The facts came after the text, or all at once: the whole reading decides now, never unchecked.
    const { text, ...facts } = result.reading;
    if (!state.start) begin(facts);
    if (state.start?.stream) release(text, true);
  }
  return finish(result.usage, state.refusal);
}

/**
 * The context slice of one question (AC5, AC20), read on the server: never a number from the app. Also
 * returns the weight log it read, which the soft stop's evaluation needs (AC11).
 */
async function buildContext(
  deps: Pick<Deps, 'store'>,
  userId: string,
  profile: Profile,
  me: MeRecord,
  request: Pick<AssistantAskRequest, 'today' | 'locale'>,
) {
  const { today, locale } = request;
  const [weights, mealItems, workouts, program, plan, checkins, reviews, memories] =
    await Promise.all([
      // Two windows of the trend; the first also holds the 7 days of the low-BMI recovery rule.
      deps.store.listWeights(
        userId,
        addDays(today, -(2 * WEIGHT_TREND_RULES.windowDays - 1)),
        today,
      ),
      deps.store.listMealItems(userId, today, today),
      // The rotation reads the latest routine session, as the app's cached log (spec 010 AC19).
      deps.store.listWorkouts(userId, addDays(today, -(WORKOUT_LIMITS.cacheDays - 1)), today),
      deps.store.getProgram(userId),
      deps.store.listPlan(userId, today, today),
      deps.store.listCheckins(userId, addDays(today, -USUAL_SLEEP.days), today),
      deps.store.listWeeklyReviews(userId, 1),
      memoryNotes(deps, userId),
    ]);
  const targets = me.targets ? targetsOnly(me.targets) : null;
  const daily = latestPerDay(checkins);
  const checkin = daily.find((c) => c.localDate === today) ?? null;
  const context = assistantContext({
    today,
    locale,
    profile,
    dietaryPrefs: me.dietaryPrefs,
    targets,
    breakdown: assistantBreakdown(profile, targets, today, weights),
    mealItems,
    training: todayTraining({
      today,
      activities: profile.plannedActivities.map((a) => ({ ...a, days: a.days ?? [] })),
      program,
      workouts,
      planned: plan.workouts,
    }),
    workouts: workouts.filter((w) => w.localDate === today),
    checkin,
    usualSleepMinutes: usualSleep(daily, today),
    review: reviews[0] ?? null,
    weights,
    memories,
  });
  return { context, weights };
}

export type AskAssistantResult =
  AssistantAskResponse | 'no_profile' | 'cap_reached' | 'ai_unavailable';

/**
 * The `ai_usage` row of an answered call: a refused answer stores its reason, never its text (AC7); an
 * answer stopped after some sentences stores `incomplete:<reason>` (spec 019 AC5). Both count.
 */
function usageRecord(answer: AssistantAnswer & { usage: AiUsage }): AiUsageRecord {
  const { refusal, usage } = answer;
  if (!refusal) return usage;
  return {
    ...usage,
    status: answer.reply.kind === 'answer' ? `incomplete:${refusal}` : `ungrounded:${refusal}`,
  };
}

/** A question ready for the model: the cap read and the slice built (AC5, AC15). */
interface PreparedQuestion {
  cap: Awaited<ReturnType<typeof dailyCap>>;
  context: AssistantContext;
  weights: Awaited<ReturnType<typeof buildContext>>['weights'];
}

/**
 * Before the model (spec 015; spec 019 AC1): a profile is needed, and the cap stops a question only
 * when it needs the model, so a support or crisis reply is never stopped by it.
 */
async function prepareQuestion(
  deps: Deps,
  userId: string,
  request: AssistantAskRequest,
): Promise<PreparedQuestion | 'no_profile' | 'cap_reached'> {
  const me = await effectiveMe(deps, userId);
  const profile = me.profile;
  if (!profile) return 'no_profile';

  const cap = await dailyCap(deps, userId, 'assistant', { answeredOnly: true });
  const needsModel = !skipsModel(assistantSafetySignals(request.question));
  if (needsModel && !cap.allowed) return 'cap_reached';

  const { context, weights } = await buildContext(deps, userId, profile, me, request);
  return { cap, context, weights };
}

/**
 * After the model: the call is recorded (only an answered one counts, AC15), an eating-disorder or
 * self-harm signal sets the sticky `ed_soft_stop` and recomputes the targets (AC11), and the response
 * carries the flag change and the questions left.
 */
async function finishQuestion(
  deps: Deps,
  userId: string,
  request: AssistantAskRequest,
  prepared: PreparedQuestion,
  answer: AssistantAnswer,
): Promise<AssistantAskResponse> {
  if (answer.usage) {
    await recordAiCall(deps, userId, usageRecord({ ...answer, usage: answer.usage }));
  }

  const flagsChanged = answer.raisesEdSoftStop
    ? await raiseEdSoftStop(deps, userId, request.today, prepared.weights)
    : false;

  return {
    ...answer.reply,
    flagsChanged,
    remainingToday: Math.max(0, prepared.cap.remaining - (answer.usage ? 1 : 0)),
  };
}

/** Whether an account sees the thinking switch (spec 019 AC14): its email is on `ASSISTANT_LAB_EMAILS`. */
export function isAssistantLab(deps: Pick<Deps, 'assistantLabEmails'>, user: AuthUser): boolean {
  const email = user.email?.trim().toLowerCase();
  return Boolean(email) && deps.assistantLabEmails.some((lab) => lab.toLowerCase() === email);
}

/** The question as the model gets it: `off` only for a lab account, else the evaluated mode (AC14). */
function questionFor(
  deps: Pick<Deps, 'assistantLabEmails'>,
  user: AuthUser,
  request: AssistantAskRequest,
): AssistantAskRequest {
  const thinking = request.thinking === 'off' && isAssistantLab(deps, user) ? 'off' : 'adaptive';
  return { ...request, thinking };
}

/**
 * `POST /me/assistant/ask` (spec 015 AC5–AC16). The question's own safety terms come first, so a
 * support or crisis reply is never stopped by the cap; only a question the model answered counts
 * (failed calls are recorded, not counted: AC15, AC16). An eating-disorder or self-harm signal sets
 * the sticky `ed_soft_stop` and recomputes the targets (AC11). Nothing but the `ai_usage` row is
 * stored, and the question, the history and the answer are never logged (AC20).
 */
export async function askAssistant(
  deps: Deps,
  user: AuthUser,
  request: AssistantAskRequest,
): Promise<AskAssistantResult> {
  const prepared = await prepareQuestion(deps, user.userId, request);
  if (typeof prepared === 'string') return prepared;
  let answer: AssistantAnswer;
  try {
    answer = await answerAssistantQuestion(
      deps.askAssistant,
      prepared.context,
      questionFor(deps, user, request),
    );
  } catch (failure) {
    if (!(failure instanceof AiUnavailableError)) throw failure;
    await recordAiFailure(deps, user.userId, failure);
    return 'ai_unavailable';
  }
  return finishQuestion(deps, user.userId, request, prepared, answer);
}

/**
 * The model's part of a streamed question: sends each checked sentence through `onSentence`, then
 * resolves with the whole response, or `ai_unavailable` when the model failed before any sentence
 * (recorded, not counted: spec 019 AC5).
 */
export type AssistantStreamRun = (
  onSentence: (sentence: string) => void,
) => Promise<AssistantAskResponse | 'ai_unavailable'>;

/**
 * `POST /me/assistant/ask/stream` (spec 019 AC1): the checks of `askAssistant` before the model, so a
 * refusal answers as JSON before any stream starts; then the run that streams the answer.
 */
export async function startAssistantStream(
  deps: Deps,
  user: AuthUser,
  request: AssistantAskRequest,
): Promise<'no_profile' | 'cap_reached' | AssistantStreamRun> {
  const prepared = await prepareQuestion(deps, user.userId, request);
  if (typeof prepared === 'string') return prepared;
  const question = questionFor(deps, user, request);
  return async (onSentence) => {
    let answer: AssistantAnswer;
    try {
      answer = await streamAssistantQuestion(
        deps.streamAssistant,
        prepared.context,
        question,
        onSentence,
        () => deps.now().getTime(),
      );
    } catch (failure) {
      if (!(failure instanceof AiUnavailableError)) throw failure;
      await recordAiFailure(deps, user.userId, failure);
      return 'ai_unavailable';
    }
    return finishQuestion(deps, user.userId, request, prepared, answer);
  };
}
