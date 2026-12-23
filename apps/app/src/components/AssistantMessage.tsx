import type { AssistantConversationEntry, AssistantReply } from '@pt/api-client';
import { ASSISTANT_LIMITS, type CoachUnavailable } from '@pt/contracts';
import { maskAnswerNumbers } from '@pt/core';
import { tokens } from '@pt/ui';
import { useCallback, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useScreenReader } from '@/hooks/useAccessibilityPrefs';
import { useAssistantNavigation } from '@/hooks/useAssistant';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AnswerSources } from './AnswerSources';
import { AppText } from './AppText';
import { AssistantWaiting } from './AssistantWaiting';
import { Button } from './Button';
import { FixedReply } from './FixedReply';
import { Notice } from './Notice';
import { RevealedAnswer, useRevealsAnswer } from './RevealedAnswer';
import { SupportReply } from './SupportReply';

/**
 * One question and its reply (spec 015 AC3, AC9–AC13, AC16): the question on the right, the reply on
 * the left with its sources, notices and buttons, or the failure with "Reintentar". While it is sent,
 * the wait's status lines until the first sentence, then the answer growing sentence by sentence; a
 * connection lost after some sentences keeps them above "Reintentar" (spec 019 AC7–AC9). Text is plain
 * (AC21). With `hideNumbers` (`ed_soft_stop`), an older answer shows its numbers hidden (decided
 * 2026-11-30). The coach's replies carry its label, and `coachNotice` says why the assistant goes on in
 * its place (spec 033 AC1, AC2). `onUndo`: "No me refería a eso" under a support or crisis reply (spec 017 AC3).
 */
export function AssistantMessage({
  entry,
  hideNumbers,
  canRetry,
  onRetry,
  announce,
  onUndo,
  coachNotice,
  coachCap,
  children,
}: {
  entry: AssistantConversationEntry;
  hideNumbers: boolean;
  canRetry: boolean;
  onRetry: () => void;
  /** The latest reply is announced to screen readers. */
  announce: boolean;
  onUndo?: (() => void) | undefined;
  coachNotice: CoachUnavailable | null;
  /** The coach answers of a day on the plan. */
  coachCap: number;
  /** Under the reply: what the question gave to remember (spec 032 AC1). */
  children?: ReactNode;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const screenReader = useScreenReader();
  const a = t.assistant;
  // An answer that streams in while this screen shows it is revealed sentence by sentence; one
  // restored from the device, or any other reply, shows at once (spec 019 AC3, AC4, AC7).
  const sending = entry.reply === null && entry.failure === null;
  const [live, setLive] = useState(sending);
  if (sending && !live) setLive(true);
  const partial = entry.partial ?? '';
  // With a screen reader the sentences wait for the end, so the answer is announced once (AC11); a
  // cut answer shows what arrived.
  const streamed = !entry.reply && partial !== '' && (entry.failure !== null || !screenReader);
  return (
    <View style={styles.exchange} testID={`ask-entry-${entry.id}`}>
      <View
        style={[styles.question, { backgroundColor: colors.infoSurface }]}
        accessibilityLabel={format(a.question, { text: entry.question })}
        testID="ask-question"
      >
        <AppText selectable>{entry.question}</AppText>
      </View>
      <View accessibilityLiveRegion={announce ? 'polite' : 'none'} style={styles.replyWrap}>
        {coachNotice ? (
          <Notice
            tone="info"
            message={
              coachNotice === 'cap'
                ? format(a.coach.capSpent, { max: String(coachCap) })
                : a.coach.budgetSpent
            }
            testID={`ask-coach-${coachNotice}`}
          />
        ) : null}
        {/* One card from the first sentence to the end, so the reveal goes on where it was. */}
        {entry.reply || streamed ? (
          <ReplyCard
            reply={entry.reply}
            text={entry.reply ? (entry.reply.text ?? '') : partial}
            hideNumbers={hideNumbers}
            onUndo={onUndo}
            reveal={live}
            coach={entry.reply ? entry.reply.coach?.answered === true : entry.coachWriting === true}
          />
        ) : null}
        {entry.reply ? null : entry.failure === 'ai_cap_reached' ? (
          <Notice
            tone="warning"
            message={format(a.capReached, { max: String(ASSISTANT_LIMITS.perDay) })}
            testID="ask-failure-ai_cap_reached"
          />
        ) : entry.failure ? (
          <Notice
            tone={entry.failure === 'other' ? 'danger' : 'warning'}
            message={a.failures[entry.failure]}
            testID={`ask-failure-${entry.failure}`}
          >
            <View style={styles.actions}>
              <Button
                variant="secondary"
                label={t.common.retry}
                onPress={onRetry}
                disabled={!canRetry}
                testID="ask-retry"
              />
            </View>
          </Notice>
        ) : streamed ? null : (
          <AssistantWaiting step={entry.step} />
        )}
      </View>
      {children}
    </View>
  );
}

function ReplyCard({
  reply,
  text,
  hideNumbers,
  onUndo,
  reveal,
  coach,
}: {
  /** Null while the answer streams in (spec 019 AC7). */
  reply: AssistantReply | null;
  /** The answer's text: the sentences received so far, then the reply's. */
  text: string;
  hideNumbers: boolean;
  onUndo: (() => void) | undefined;
  /** Reveal the answer sentence by sentence; its sources and buttons follow it (spec 019 AC3). */
  reveal: boolean;
  /** The coach wrote it (spec 033 AC1). */
  coach: boolean;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const nav = useAssistantNavigation();
  const a = t.assistant;
  const isAnswer = reply === null || reply.kind === 'answer';
  const shown = hideNumbers ? maskAnswerNumbers(text) : text;
  const animate = useRevealsAnswer(reveal && isAnswer);
  const [revealed, setRevealed] = useState<string | null>(null);
  const onRevealed = useCallback((whole: string) => setRevealed(whole), []);
  // The sources, notices and buttons come at the end, once the last sentence shows (spec 019 AC7).
  const done = reply && (!animate || revealed === shown) ? reply : null;
  return (
    <View
      style={[styles.reply, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`ask-reply-card-${reply?.kind ?? 'streaming'}`}
    >
      {coach && reply?.kind !== 'support' && reply?.kind !== 'crisis' ? (
        <AppText variant="caption" weight="semibold" tone="primary" testID="ask-coach-label">
          {a.coach.label}
        </AppText>
      ) : null}
      {reply === null || reply.kind === 'answer' ? (
        <>
          <RevealedAnswer
            text={shown}
            animate={animate}
            onRevealed={onRevealed}
            testID="ask-answer"
          />
          {done && shown !== text ? (
            <AppText variant="caption" tone="muted" testID="ask-numbers-hidden">
              {a.numbersHidden}
            </AppText>
          ) : null}
        </>
      ) : reply.kind === 'support' || reply.kind === 'crisis' ? (
        <SupportReply kind={reply.kind} onUndo={onUndo} />
      ) : (
        <FixedReply kind={reply.kind} coach={coach} actions={reply.actions} />
      )}
      {done
        ? done.notices.map((notice) => (
            <Notice
              key={notice}
              tone={notice === 'pain' ? 'warning' : 'info'}
              message={a.notices[notice]}
              testID={`ask-notice-${notice}`}
            />
          ))
        : null}
      {done?.kind === 'answer' ? (
        <AnswerSources
          citations={done.citations}
          contextRefs={done.contextRefs}
          coach={done.coach}
        />
      ) : null}
      {done && done.actions.length > 0 ? (
        <View style={styles.actions}>
          {done.actions.map((action) => (
            <Button
              key={action}
              variant="secondary"
              label={a.actions[action]}
              onPress={() => nav.openAction(action)}
              testID={`ask-action-${action}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  exchange: { gap: tokens.space.sm },
  question: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
  },
  replyWrap: { alignSelf: 'stretch', gap: tokens.space.sm },
  reply: {
    alignSelf: 'flex-start',
    width: '100%',
    gap: tokens.space.sm,
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
