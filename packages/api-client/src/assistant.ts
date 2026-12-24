/**
 * The questions assistant on the device (spec 015). The conversation lives only here (AC4): it is kept
 * in the query cache, which the offline cache saves per user, restores at start and removes at sign-out
 * (spec 003 AC22), so it survives a restart and never reaches another account. The API stores nothing
 * of it; a request sends the last answered exchanges as history.
 *
 * A question needs a connection (AC16): it is never paused, queued or retried. A failure keeps the
 * question with "Reintentar", which sends it again under the same id.
 */
import {
  ASSISTANT_LIMITS,
  type AssistantAskResponse,
  type AssistantExchange,
  type AssistantThinking,
  type AssistantTopic,
  type CoachStep,
  type CoachUnavailable,
  type Locale,
} from '@pt/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import { meKey, reviewKey } from './keys';

export const assistantKeys = {
  /** The conversation and what the last reply said about the daily cap. */
  conversation: ['assistant', 'conversation'] as const,
  /** The mutation of one question. */
  ask: ['assistant', 'ask'] as const,
  /** Whether this account sees the thinking switch (spec 019 AC14). */
  labs: ['assistant', 'labs'] as const,
};

/** A reply as the device keeps it: the response without the count and the flag change. */
export type AssistantReply = Omit<AssistantAskResponse, 'flagsChanged' | 'remainingToday'>;

/**
 * Why a question got no reply. `ai_cap_reached` disables the field until the next UTC day (AC15);
 * every other one offers "Reintentar" (AC16): `network` also covers a time-out and a question left
 * sending when the app closed; `stream_lost` is any of them after some sentences of a streamed answer
 * arrived, which stay on the screen (spec 019 AC9).
 */
export type AssistantFailure =
  'ai_unavailable' | 'ai_cap_reached' | 'network' | 'stream_lost' | 'other';

/** One question and its reply. Neither a reply nor a failure: still sending. */
export interface AssistantConversationEntry {
  /** A client id; "Reintentar" sends the question again under it. */
  id: string;
  question: string;
  topic: AssistantTopic | null;
  askedAt: string;
  reply: AssistantReply | null;
  failure: AssistantFailure | null;
  /**
   * The sentences of the answer received so far (spec 019 AC7), shown before the reply; after it, the
   * reply's text. Absent in a conversation saved before spec 019.
   */
  partial?: string;
  /** What the coach is doing (spec 033 AC15), until its first sentence; absent when it does not answer. */
  step?: CoachStep;
  /** The sentences arriving are the coach's (spec 033 AC1), so the label shows from the first one. */
  coachWriting?: boolean;
}

export interface AssistantConversation {
  /** Oldest first, at most `ASSISTANT_LIMITS.deviceMessagesMax` messages (a question, a reply). */
  entries: AssistantConversationEntry[];
  /** The questions left on one UTC day, as the last reply (or a 429) said (AC15). */
  remaining: { utcDay: string; count: number } | null;
  /**
   * The coach answers left on one UTC day (spec 033 AC18), as the last reply said. Absent before one, or
   * in a conversation saved before spec 033.
   */
  coachRemaining?: { utcDay: string; count: number };
}

export const EMPTY_CONVERSATION: AssistantConversation = { entries: [], remaining: null };

/** What one question sends. `askedAt` is the time the user tapped (or retried). */
export interface AskAssistantVariables {
  id: string;
  question: string;
  topic: AssistantTopic | null;
  /** The user's local date (spec 010 AC6's day start). */
  today: string;
  locale: Locale;
  askedAt: string;
  /** The thinking switch of a listed account (spec 019 AC14); absent, the evaluated mode. */
  thinking?: AssistantThinking;
}

const withoutStep = ({ step: _, ...entry }: AssistantConversationEntry) => entry;

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/** Messages of the entries: a question, plus its reply when it has one. */
export const messageCount = (entries: readonly AssistantConversationEntry[]): number =>
  entries.reduce((sum, entry) => sum + (entry.reply ? 2 : 1), 0);

/** Drops the oldest entries until the messages fit the device limit (AC4). */
export function trimConversation(
  entries: readonly AssistantConversationEntry[],
  max: number = ASSISTANT_LIMITS.deviceMessagesMax,
): AssistantConversationEntry[] {
  let start = 0;
  let count = messageCount(entries);
  while (count > max && start < entries.length) {
    count -= entries[start]!.reply ? 2 : 1;
    start += 1;
  }
  return entries.slice(start);
}

/**
 * The history of a question (AC4): the last exchanges before it whose reply is an AI answer, oldest
 * first. Fixed replies stay out: they carry no text of the model, and a safety question sent again
 * would read as a new signal.
 */
export function assistantHistory(
  entries: readonly AssistantConversationEntry[],
  beforeId: string,
): AssistantExchange[] {
  const index = entries.findIndex((entry) => entry.id === beforeId);
  return (index === -1 ? entries : entries.slice(0, index))
    .flatMap((entry) =>
      entry.reply?.kind === 'answer' && entry.reply.text
        ? [{ question: entry.question, answer: entry.reply.text }]
        : [],
    )
    .slice(-ASSISTANT_LIMITS.historyExchangesMax);
}

/** The question shown at once (AC3); a retry clears its failure and keeps its place. */
export function withQuestion(
  conversation: AssistantConversation,
  variables: Pick<AskAssistantVariables, 'id' | 'question' | 'topic' | 'askedAt'>,
): AssistantConversation {
  const { id, question, topic, askedAt } = variables;
  const entry: AssistantConversationEntry = {
    id,
    question,
    topic,
    askedAt,
    reply: null,
    failure: null,
    partial: '',
  };
  const exists = conversation.entries.some((e) => e.id === id);
  const entries = exists
    ? conversation.entries.map((e) => (e.id === id ? entry : e))
    : [...conversation.entries, entry];
  return { ...conversation, entries: trimConversation(entries) };
}

/** What the coach is doing now (spec 033 AC15). */
export function withStep(
  conversation: AssistantConversation,
  id: string,
  step: CoachStep,
): AssistantConversation {
  return {
    ...conversation,
    entries: conversation.entries.map((entry) => (entry.id === id ? { ...entry, step } : entry)),
  };
}

/** The reply of a question, and the questions left today. A cleared question only updates the count. */
export function withReply(
  conversation: AssistantConversation,
  id: string,
  response: AssistantAskResponse,
  now: Date,
): AssistantConversation {
  const reply: AssistantReply = {
    kind: response.kind,
    text: response.text,
    citations: response.citations,
    contextRefs: response.contextRefs,
    notices: response.notices,
    actions: response.actions,
    ...(response.coach ? { coach: response.coach } : {}),
  };
  const entries = conversation.entries.map((entry) =>
    entry.id === id ? { ...withoutStep(entry), reply, failure: null } : entry,
  );
  const left = response.coach && { utcDay: utcDay(now), count: response.coach.remainingToday };
  return {
    ...conversation,
    ...(left ? { coachRemaining: left } : {}),
    entries: trimConversation(entries),
    remaining: { utcDay: utcDay(now), count: response.remainingToday },
  };
}

/** One more sentence of a streamed answer (spec 019 AC7). */
export function withSentence(
  conversation: AssistantConversation,
  id: string,
  sentence: string,
): AssistantConversation {
  if (!conversation.entries.some((entry) => entry.id === id)) return conversation;
  return {
    ...conversation,
    entries: conversation.entries.map((entry) =>
      entry.id === id
        ? {
            ...withoutStep(entry),
            // The coach says `writing` before its text; the assistant, asked after it, never does.
            ...(entry.step === 'writing' ? { coachWriting: true } : {}),
            partial: (entry.partial ?? '') + sentence,
          }
        : entry,
    ),
  };
}

/**
 * A failed question stays with its failure; a 429 means none is left today (AC15). After some
 * sentences of a streamed answer, any failure but the cap is the lost connection (spec 019 AC9).
 */
export function withFailure(
  conversation: AssistantConversation,
  id: string,
  failure: AssistantFailure,
  now: Date,
): AssistantConversation {
  const failed = (entry: AssistantConversationEntry): AssistantFailure =>
    entry.partial && failure !== 'ai_cap_reached' ? 'stream_lost' : failure;
  return {
    ...conversation,
    entries: conversation.entries.map((entry) =>
      entry.id === id ? { ...withoutStep(entry), failure: failed(entry) } : entry,
    ),
    remaining:
      failure === 'ai_cap_reached' ? { utcDay: utcDay(now), count: 0 } : conversation.remaining,
  };
}

/** The questions left today, or null when no reply of today said it (AC15). */
export function remainingToday(conversation: AssistantConversation, now: Date): number | null {
  const { remaining } = conversation;
  return remaining && remaining.utcDay === utcDay(now) ? remaining.count : null;
}

/** The coach answers left today, or null when no reply of today said it (spec 033 AC18). */
export function coachRemainingToday(conversation: AssistantConversation, now: Date): number | null {
  const { coachRemaining } = conversation;
  return coachRemaining && coachRemaining.utcDay === utcDay(now) ? coachRemaining.count : null;
}

/**
 * Why the assistant goes on in the coach's place, for the notice under a reply (spec 033 AC2). Said once
 * a day for each reason: the next replies do not repeat it. Never under a support or crisis reply.
 */
export function coachNotice(
  entries: readonly AssistantConversationEntry[],
  index: number,
): CoachUnavailable | null {
  const said = (entry: AssistantConversationEntry | undefined): CoachUnavailable | null =>
    entry?.reply && entry.reply.kind !== 'support' && entry.reply.kind !== 'crisis'
      ? (entry.reply.coach?.unavailable ?? null)
      : null;
  const entry = entries[index];
  const reason = said(entry);
  if (!entry || !reason) return null;
  const day = entry.askedAt.slice(0, 10);
  const before = entries.slice(0, index);
  return before.some((e) => e.askedAt.slice(0, 10) === day && said(e) === reason) ? null : reason;
}

/** The failure of an ask error. A `TypeError` is what `fetch` throws offline, and a time-out too. */
export function assistantFailure(error: unknown): AssistantFailure {
  if (isApiError(error, 'ai_unavailable')) return 'ai_unavailable';
  if (isApiError(error, 'ai_cap_reached')) return 'ai_cap_reached';
  if (error instanceof TypeError) return 'network';
  return 'other';
}

/**
 * The conversation as the screen shows it: a question still marked as sending whose request is not
 * running (the app closed while it was sent) is a failure with "Reintentar".
 */
export function settledConversation(
  conversation: AssistantConversation,
  sendingIds: readonly string[],
): AssistantConversation {
  const stale = (entry: AssistantConversationEntry) =>
    entry.reply === null && entry.failure === null && !sendingIds.includes(entry.id);
  if (!conversation.entries.some(stale)) return conversation;
  return {
    ...conversation,
    entries: conversation.entries.map((entry) =>
      stale(entry) ? { ...entry, failure: entry.partial ? 'stream_lost' : 'network' } : entry,
    ),
  };
}

export const readConversation = (queryClient: QueryClient): AssistantConversation =>
  queryClient.getQueryData<AssistantConversation>(assistantKeys.conversation) ?? EMPTY_CONVERSATION;

function updateConversation(
  queryClient: QueryClient,
  update: (conversation: AssistantConversation) => AssistantConversation,
): void {
  queryClient.setQueryData<AssistantConversation>(assistantKeys.conversation, (cached) =>
    update(cached ?? EMPTY_CONVERSATION),
  );
}

/** "Borrar conversación" (AC4), after the screen's confirmation. The count of today stays. */
export function clearConversation(queryClient: QueryClient): void {
  updateConversation(queryClient, (conversation) => ({ ...conversation, entries: [] }));
}

/**
 * One question (AC3, AC4, AC11, AC15, AC16): shown at once, sent with the last answered exchanges
 * before it, never paused and replayed later (`networkMode: 'always'`) and never retried. Its answer
 * streams in sentence by sentence (spec 019). A reply that set `ed_soft_stop` fetches `/me` and the
 * review again, so the numbers hide everywhere (AC11).
 */
export function askAssistantMutationOptions(
  api: ApiClient,
  queryClient: QueryClient,
  now: () => Date = () => new Date(),
) {
  return {
    mutationKey: assistantKeys.ask,
    networkMode: 'always',
    retry: false,
    onMutate: (variables: AskAssistantVariables) => {
      updateConversation(queryClient, (conversation) => withQuestion(conversation, variables));
    },
    mutationFn: ({ id, question, topic, today, locale, thinking }: AskAssistantVariables) =>
      api.askAssistantStream(
        {
          question,
          history: assistantHistory(readConversation(queryClient).entries, id),
          topic,
          today,
          locale,
          thinking: thinking ?? 'adaptive',
          // This app can show a coach reply (spec 033 AC4); the API answers with it on a premium plan.
          coach: true,
        },
        {
          onStep: (step) =>
            updateConversation(queryClient, (conversation) => withStep(conversation, id, step)),
          onSentence: (sentence) =>
            updateConversation(queryClient, (conversation) =>
              withSentence(conversation, id, sentence),
            ),
        },
      ),
    onSuccess: async (response: AssistantAskResponse, { id }: AskAssistantVariables) => {
      updateConversation(queryClient, (conversation) =>
        withReply(conversation, id, response, now()),
      );
      if (response.flagsChanged) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: meKey }),
          queryClient.invalidateQueries({ queryKey: reviewKey }),
        ]);
      }
    },
    onError: (error: unknown, { id }: AskAssistantVariables) => {
      updateConversation(queryClient, (conversation) =>
        withFailure(conversation, id, assistantFailure(error), now()),
      );
    },
  } as const;
}
