import {
  ASSISTANT_LIMITS,
  AssistantTopicSchema,
  PREMIUM_LIMITS,
  type AssistantSuggestion,
  type AssistantTopic,
  type Profile,
  type SoftStopStatus,
} from '@pt/contracts';
import {
  coachNotice,
  coachRemainingToday,
  remainingToday,
  type AssistantConversationEntry,
} from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { AppText } from '@/components/AppText';
import { AskField } from '@/components/AskField';
import { AssistantMessage } from '@/components/AssistantMessage';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { MemorySuggestion } from '@/components/MemorySuggestion';
import { Notice } from '@/components/Notice';
import { SupportResources } from '@/components/SafetyNotices';
import { Screen } from '@/components/Screen';
import { SuggestionChips } from '@/components/SuggestionChips';
import { ThinkingSwitch } from '@/components/ThinkingSwitch';
import { useAssistantSuggestions, useCoach } from '@/hooks/useAssistant';
import { useI18n } from '@/hooks/useI18n';
import { useMemorySuggestion } from '@/hooks/useMemorySuggestion';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useToday } from '@/hooks/useToday';
import { useAskAssistant, useAssistantConversation, useAssistantLabs, useMe } from '@/lib/api';
import { useAssistantThinking } from '@/lib/assistantPrefs';
import { newId } from '@/lib/id';

/** How close to the end the list must be to follow a growing answer (spec 019 AC7). */
const FOLLOW_SLACK = 48;
/** The coach answers left from which the screen says how many (spec 033 AC18). */
const COACH_NOTICE_AT = 2;

/**
 * The questions assistant (spec 015): a conversation kept only on this device, suggested questions
 * (one tap sends one) and a field. Answers stream in sentence by sentence (spec 019); a listed account
 * also sees the thinking switch (AC14). `?topic=` comes from an entry point (targets, session, review): its
 * question comes first among the suggestions and is sent as the entry point (AC1). Nothing is sent
 * until the user taps; offline the conversation shows and every input is disabled (AC16). `?text=` is a
 * question said to the voice commands (spec 021 AC12): it waits in the field. On a premium plan the coach
 * answers here (spec 033), and the assistant goes on when it cannot.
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
  const coach = useCoach(profile);
  // The last reply knows better than the plan's count, which may be older.
  const coachLeft = coach
    ? (coachRemainingToday(conversation, new Date()) ?? coach.remaining)
    : null;
  // With none left the assistant answers, which does not know what the coach's questions ask.
  const suggestions = useAssistantSuggestions(profile, topic, coachLeft !== null && coachLeft > 0);
  const memory = useMemorySuggestion();
  /** The entry whose question `memory` belongs to: the last one asked. */
  const [memoryOf, setMemoryOf] = useState<string | null>(null);
  const labs = useAssistantLabs();
  const thinking = useAssistantThinking();
  const thinkingSwitch = labs.data?.thinkingSwitch === true;
  const [text, setText] = useState(() => initialText.slice(0, ASSISTANT_LIMITS.questionMax));
  const [tooShort, setTooShort] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  // The list follows a growing answer unless the person has scrolled up (spec 019 AC7).
  const following = useRef(true);
  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = nativeEvent;
    following.current =
      contentOffset.y + layoutMeasurement.height >= contentSize.height - FOLLOW_SLACK;
  };

  const { entries } = conversation;
  const left = remainingToday(conversation, new Date());
  // The coach still answers with the assistant's questions spent (spec 033 D28).
  const capped = left === 0 && !coachLeft;
  const sending = entries.some((e) => e.reply === null && e.failure === null);
  const canSend = online && !capped && !sending;
  const hideNumbers = profile.safetyFlags.includes('ed_soft_stop');
  // "No me refería a eso" sits under the latest support or crisis reply while the undo is open (spec
  // 017 AC3).
  const undoId = paths?.undo
    ? entries.findLast((e) => e.reply?.kind === 'support' || e.reply?.kind === 'crisis')?.id
    : undefined;
  const openUndo = () => router.push({ pathname: '/settings/numbers', params: { kind: 'undo' } });

  const suggested: readonly string[] = Object.values(a.suggestions);
  const send = (question: string, id: string = newId()) => {
    const written = !suggested.includes(question);
    following.current = true;
    memory.clear();
    setMemoryOf(id);
    ask.mutate(
      {
        id,
        question,
        topic,
        today,
        locale,
        askedAt: new Date().toISOString(),
        ...(thinkingSwitch ? { thinking } : {}),
      },
      {
        // Only an answered question written by the user may hold something to remember (spec 032
        // AC1, AC3); the suggested ones hold nothing.
        onSuccess: ({ kind }) => {
          if (written && kind === 'answer') memory.look('assistant', question);
        },
      },
    );
  };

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
          ) : null}
          {online && !capped && coach && coachLeft !== null && coachLeft <= COACH_NOTICE_AT ? (
            <AppText variant="caption" tone="muted" testID="ask-coach-remaining">
              {coachLeft === 0
                ? a.coach.remainingNone
                : coachLeft === 1
                  ? a.coach.remainingOne
                  : format(a.coach.remaining, { count: String(coachLeft) })}
            </AppText>
          ) : null}
          {online &&
          !capped &&
          !coachLeft &&
          left !== null &&
          left <= ASSISTANT_LIMITS.remainingNoticeAt ? (
            <AppText variant="caption" tone="muted" testID="ask-remaining">
              {left === 1 ? a.remainingOne : format(a.remaining, { count: String(left) })}
            </AppText>
          ) : null}
          {thinkingSwitch ? <ThinkingSwitch /> : null}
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
        onScroll={onScroll}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (following.current) scroll.current?.scrollToEnd({ animated: false });
        }}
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
            {coach ? (
              <AppText tone="muted" testID="ask-coach-intro">
                {a.coach.intro}
              </AppText>
            ) : null}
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
              coachNotice={coachNotice(entries, index)}
              coachCap={coach?.cap ?? PREMIUM_LIMITS.coachPerDay.beta_premium}
            >
              {entry.id === memoryOf ? <MemorySuggestion found={memory.found} /> : null}
            </AssistantMessage>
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
