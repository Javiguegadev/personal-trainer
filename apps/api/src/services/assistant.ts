import { AiUnavailableError, type AiUsage, type AskAssistant } from '@pt/ai';
import {
  WORKOUT_LIMITS,
  type AssistantAskRequest,
  type AssistantAskResponse,
  type AssistantContext,
  type Profile,
} from '@pt/contracts';
import {
  USUAL_SLEEP,
  WEIGHT_TREND_RULES,
  addDays,
  assistantBreakdown,
  assistantContext,
  assistantReply,
  assistantSafetySignals,
  latestPerDay,
  profileWithEdSoftStop,
  skipsModel,
  targetsOnly,
  todayTraining,
  usualSleep,
  type AnswerRefusal,
  type AssistantReplyResult,
} from '@pt/core';
import type { AiUsageRecord, Deps, MeRecord } from '../deps';
import { recordAiCall, recordAiFailure } from './ai-budget';
import { dailyCap } from './entitlements';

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
 * The questions pipeline (spec 015 AC5–AC14): the question's own safety terms first (eating disorder,
 * self-harm and pregnancy skip the model), then the model's reading, then `assistantReply` in @pt/core,
 * which validates an answer and turns every other kind into a fixed reply. Throws `AiUnavailableError`
 * from the model call (503 `ai_unavailable`, not counted). The eval runs this same function.
 */
export async function answerAssistantQuestion(
  ask: AskAssistant,
  context: AssistantContext,
  request: Pick<AssistantAskRequest, 'question' | 'history' | 'topic'>,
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
  });
  return { ...assistantReply({ questionSignals, reading, context }), usage };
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
  const [weights, mealItems, workouts, program, plan, checkins, reviews] = await Promise.all([
    // Two windows of the trend; the first also holds the 7 days of the low-BMI recovery rule.
    deps.store.listWeights(userId, addDays(today, -(2 * WEIGHT_TREND_RULES.windowDays - 1)), today),
    deps.store.listMealItems(userId, today, today),
    // The rotation reads the latest routine session, as the app's cached log (spec 010 AC19).
    deps.store.listWorkouts(userId, addDays(today, -(WORKOUT_LIMITS.cacheDays - 1)), today),
    deps.store.getProgram(userId),
    deps.store.listPlan(userId, today, today),
    deps.store.listCheckins(userId, addDays(today, -USUAL_SLEEP.days), today),
    deps.store.listWeeklyReviews(userId, 1),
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
  });
  return { context, weights };
}

export type AskAssistantResult =
  AssistantAskResponse | 'no_profile' | 'cap_reached' | 'ai_unavailable';

/** The `ai_usage` row of an answered call: a refused answer stores its reason, never its text (AC7). */
const usageRecord = (usage: AiUsage, refusal: AnswerRefusal | null): AiUsageRecord =>
  refusal ? { ...usage, status: `ungrounded:${refusal}` } : usage;

/**
 * `POST /me/assistant/ask` (spec 015 AC5–AC16). The question's own safety terms come first, so a
 * support or crisis reply is never stopped by the cap; only a question the model answered counts
 * (failed calls are recorded, not counted: AC15, AC16). An eating-disorder or self-harm signal sets
 * the sticky `ed_soft_stop` and recomputes the targets (AC11). Nothing but the `ai_usage` row is
 * stored, and the question, the history and the answer are never logged (AC20).
 */
export async function askAssistant(
  deps: Deps,
  userId: string,
  request: AssistantAskRequest,
): Promise<AskAssistantResult> {
  const me = await deps.store.getMe(userId);
  const profile = me.profile;
  if (!profile) return 'no_profile';

  const cap = await dailyCap(deps, userId, 'assistant', { answeredOnly: true });
  const needsModel = !skipsModel(assistantSafetySignals(request.question));
  if (needsModel && !cap.allowed) return 'cap_reached';

  const { context, weights } = await buildContext(deps, userId, profile, me, request);
  let answer: AssistantAnswer;
  try {
    answer = await answerAssistantQuestion(deps.askAssistant, context, request);
  } catch (failure) {
    if (!(failure instanceof AiUnavailableError)) throw failure;
    await recordAiFailure(deps, userId, failure);
    return 'ai_unavailable';
  }
  if (answer.usage) {
    await recordAiCall(deps, userId, usageRecord(answer.usage, answer.refusal));
  }

  const flagsChanged = answer.raisesEdSoftStop
    ? await deps.store.updateSafety(
        userId,
        (state) => {
          const change = profileWithEdSoftStop(
            state.profile,
            state.targets,
            request.today,
            weights,
          );
          // Spec 017 AC1: every signal is recorded, also while the flag is set (it restarts the
          // windows and closes the undo); the profile changes only the first time.
          return {
            profile: change && { goal: change.goal, safetyFlags: change.safetyFlags },
            ...(change && change.targets !== undefined ? { targets: change.targets } : {}),
            event: { action: 'raised', source: 'assistant' },
          };
        },
        deps.now(),
      )
    : false;

  return {
    ...answer.reply,
    flagsChanged,
    remainingToday: Math.max(0, cap.remaining - (answer.usage ? 1 : 0)),
  };
}
