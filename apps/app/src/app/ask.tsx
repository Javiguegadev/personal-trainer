import {
  ASSISTANT_LIMITS,
  AssistantTopicSchema,
  type AssistantSuggestion,
  type AssistantTopic,
  type Profile,
  type SoftStopStatus,
} from '@pt/contracts';
import { remainingToday, type AssistantConversationEntry } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { AppText } from '@/components/AppText';
import { AskField } from '@/components/AskField';
import { AssistantMessage } from '@/components/AssistantMessage';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { SupportResources } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { SuggestionChips } from '@/components/SuggestionChips';
import { useAssistantSuggestions } from '@/hooks/useAssistant';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useToday } from '@/hooks/useToday';
import { useAskAssistant, useAssistantConversation, useMe } from '@/lib/api';
import { newId } from '@/lib/id';

/**
 * The questions assistant (spec 015): a conversation kept only on this device, suggested questions
 * (one tap sends one) and a field. `?topic=` comes from an entry point (targets, session, review): its
 * question comes first among the suggestions and is sent as the entry point (AC1). Nothing is sent
 * until the user taps; offline the conversation shows and every input is disabled (AC16). `?text=` is a
 * question said to the voice commands (spec 021 AC12): it waits in the field.
 */
export default function AskRoute() {
  const me = useMe();
  const params = useLocalSearchParams<{ topic?: string; text?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  const topic = AssistantTopicSchema.safeParse(params.topic);
  return (
    <AskScreen
      profile={me.data.profile}
      softStop={me.data.softStop}
      topic={topic.success ? topic.data : null}
      initialText={typeof params.text === 'string' ? params.text : ''}
    />
  );
}

function AskScreen({
  profile,
  softStop,
  topic,
  initialText,
}: {
  profile: Profile;
  softStop: SoftStopStatus | null;
  topic: AssistantTopic | null;
  /** The question of a voice command: in the field, sent only by a tap (spec 016 AC4). */
  initialText: string;
}) {
  const { t, format, locale } = useI18n();
  const a = t.assistant;
  const router = useRouter();
  const online = useOnline();
  const paths = useSoftStop(softStop);
  const today = useToday();
  const { conversation, clear } = useAssistantConversation();
  const ask = useAskAssistant();
  const suggestions = useAssistantSuggestions(profile, topic);
  const [text, setText] = useState(() => initialText.slice(0, ASSISTANT_LIMITS.questionMax));
  const [tooShort, setTooShort] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);

  const { entries } = conversation;
  const left = remainingToday(conversation, new Date());
  const capped = left === 0;
  const sending = entries.some((e) => e.reply === null && e.failure === null);
  const canSend = online && !capped && !sending;
  const hideNumbers = profile.safetyFlags.includes('ed_soft_stop');
  // "No me refería a eso" sits under the latest support or crisis reply while the undo is open (spec
  // 017 AC3).
  const undoId = paths?.undo
    ? entries.findLast((e) => e.reply?.kind === 'support' || e.reply?.kind === 'crisis')?.id
    : undefined;
  const openUndo = () => router.push({ pathname: '/settings/numbers', params: { kind: 'undo' } });

  const send = (question: string, id: string = newId()) =>
    ask.mutate({ id, question, topic, today, locale, askedAt: new Date().toISOString() });

  const submit = () => {
    const question = text.trim();
    if (question.length < ASSISTANT_LIMITS.questionMin) {
      setTooShort(true);
      return;
    }
    setText('');
    send(question);
  };

  const askSuggestion = (suggestion: AssistantSuggestion) => send(a.suggestions[suggestion]);
  const retry = (entry: AssistantConversationEntry) => send(entry.question, entry.id);

  return (
    <Screen
      scroll={false}
      testID="ask-screen"
      footer={
        <>
          {!online ? (
            <Notice tone="info" message={a.offline} testID="ask-offline" />
          ) : capped ? (
            <Notice
              tone="warning"
              message={format(a.capReached, { max: String(ASSISTANT_LIMITS.perDay) })}
              testID="ask-capped"
            />
          ) : left !== null && left <= ASSISTANT_LIMITS.remainingNoticeAt ? (
            <AppText variant="caption" tone="muted" testID="ask-remaining">
              {left === 1 ? a.remainingOne : format(a.remaining, { count: String(left) })}
            </AppText>
          ) : null}
          <AskField
            value={text}
            onChange={(value) => {
              setText(value);
              setTooShort(false);
            }}
            onSend={submit}
            disabled={!canSend}
            sending={sending}
            error={tooShort ? a.tooShort : null}
          />
        </>
      }
    >
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
      >
        <BackLink fallback="/" />
        <View style={styles.header}>
          <AppText variant="title" accessibilityRole="header" style={styles.flex}>
            {a.title}
          </AppText>
          {entries.length > 0 && !confirmClear ? (
            <Button
              variant="ghost"
              label={a.clear}
              onPress={() => setConfirmClear(true)}
              testID="ask-clear"
            />
          ) : null}
        </View>
        {confirmClear ? (
          <Notice tone="warning" message={a.clearConfirm} testID="ask-clear-confirm">
            <View style={styles.actions}>
              <Button
                variant="danger"
                label={a.clearYes}
                onPress={() => {
                  clear();
                  setConfirmClear(false);
                }}
                testID="ask-clear-yes"
              />
              <Button
                variant="secondary"
                label={a.clearNo}
                onPress={() => setConfirmClear(false)}
                testID="ask-clear-no"
              />
            </View>
          </Notice>
        ) : null}
        {entries.length === 0 ? (
          <View style={styles.intro} testID="ask-empty">
            <AppText tone="muted">{a.intro}</AppText>
            {/* With the soft stop, the support resources stay at hand ("Safety & edge cases"). */}
            {hideNumbers ? <SupportResources /> : null}
          </View>
        ) : (
          entries.map((entry, index) => (
            <AssistantMessage
              key={entry.id}
              entry={entry}
              hideNumbers={hideNumbers}
              canRetry={canSend}
              onRetry={() => retry(entry)}
              announce={index === entries.length - 1}
              onUndo={entry.id === undoId ? openUndo : undefined}
            />
          ))
        )}
        <SuggestionChips suggestions={suggestions} onAsk={askSuggestion} disabled={!canSend} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // The list reaches the screen's edges, so its scroll bar sits there as on the other screens.
  scroll: { flex: 1, marginHorizontal: -tokens.space.lg, marginVertical: -tokens.space.lg },
  content: { gap: tokens.space.md, padding: tokens.space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  intro: { gap: tokens.space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
