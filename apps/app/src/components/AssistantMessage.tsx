import type { AssistantConversationEntry, AssistantReply } from '@pt/api-client';
import { ASSISTANT_LIMITS } from '@pt/contracts';
import { maskAnswerNumbers } from '@pt/core';
import { tokens } from '@pt/ui';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
 * the left with its sources, notices and buttons, the wait's status lines while it is sent (spec 019), or the failure with
 * "Reintentar". Text is plain (AC21). With `hideNumbers` (`ed_soft_stop`), an older answer shows its
 * numbers hidden (decided 2026-11-30). `onUndo`: "No me refería a eso" under a support or crisis reply
 * (spec 017 AC3).
 */
export function AssistantMessage({
  entry,
  hideNumbers,
  canRetry,
  onRetry,
  announce,
  onUndo,
}: {
  entry: AssistantConversationEntry;
  hideNumbers: boolean;
  canRetry: boolean;
  onRetry: () => void;
  /** The latest reply is announced to screen readers. */
  announce: boolean;
  onUndo?: (() => void) | undefined;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const a = t.assistant;
  // An answer that arrives while this screen shows the wait is revealed sentence by sentence; one
  // restored from the device, or any other reply, shows at once (spec 019 AC3, AC4).
  const status = entry.reply ? 'reply' : entry.failure ? 'failed' : 'sending';
  const [previousStatus, setPreviousStatus] = useState(status);
  const [reveal, setReveal] = useState(false);
  if (status !== previousStatus) {
    setPreviousStatus(status);
    setReveal(previousStatus === 'sending' && entry.reply?.kind === 'answer');
  }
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
        {entry.reply ? (
          <ReplyCard
            reply={entry.reply}
            hideNumbers={hideNumbers}
            onUndo={onUndo}
            reveal={reveal}
          />
        ) : entry.failure === 'ai_cap_reached' ? (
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
        ) : (
          <AssistantWaiting />
        )}
      </View>
    </View>
  );
}

function ReplyCard({
  reply,
  hideNumbers,
  onUndo,
  reveal,
}: {
  reply: AssistantReply;
  hideNumbers: boolean;
  onUndo: (() => void) | undefined;
  /** Reveal the answer sentence by sentence; its sources and buttons follow it (spec 019 AC3). */
  reveal: boolean;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const nav = useAssistantNavigation();
  const a = t.assistant;
  const text = reply.text ?? '';
  const shown = hideNumbers ? maskAnswerNumbers(text) : text;
  const animate = useRevealsAnswer(shown, reveal && reply.kind === 'answer');
  const [revealed, setRevealed] = useState(false);
  const onRevealed = useCallback(() => setRevealed(true), []);
  // The sources, notices and buttons come once the answer shows whole (spec 019 AC3).
  const complete = !animate || revealed;
  return (
    <View
      style={[styles.reply, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`ask-reply-card-${reply.kind}`}
    >
      {reply.kind === 'answer' ? (
        <>
          <RevealedAnswer
            text={shown}
            animate={animate}
            onRevealed={onRevealed}
            testID="ask-answer"
          />
          {complete && shown !== text ? (
            <AppText variant="caption" tone="muted" testID="ask-numbers-hidden">
              {a.numbersHidden}
            </AppText>
          ) : null}
        </>
      ) : reply.kind === 'support' || reply.kind === 'crisis' ? (
        <SupportReply kind={reply.kind} onUndo={onUndo} />
      ) : (
        <FixedReply kind={reply.kind} />
      )}
      {complete
        ? reply.notices.map((notice) => (
            <Notice
              key={notice}
              tone={notice === 'pain' ? 'warning' : 'info'}
              message={a.notices[notice]}
              testID={`ask-notice-${notice}`}
            />
          ))
        : null}
      {complete && reply.kind === 'answer' ? (
        <AnswerSources citations={reply.citations} contextRefs={reply.contextRefs} />
      ) : null}
      {complete && reply.actions.length > 0 ? (
        <View style={styles.actions}>
          {reply.actions.map((action) => (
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
  replyWrap: { alignSelf: 'stretch' },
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
