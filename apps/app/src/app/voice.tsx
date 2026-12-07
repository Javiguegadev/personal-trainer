import {
  VOICE_COMMAND_LIMITS,
  type Profile,
  type SoftStopStatus,
  type VoiceInputMode,
} from '@pt/contracts';
import { voiceCommandFailure } from '@pt/api-client';
import { showsFoodNumbers } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { DictationNotice, showsDictation } from '@/components/DictateButton';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import {
  VoiceFailure,
  VoiceNavigate,
  VoiceQuestion,
  VoiceSafety,
  VoiceTranscript,
  VoiceExamples,
  VoiceUnclear,
  VoiceWaiting,
} from '@/components/VoiceCommandResult';
import { MicrophoneIcon } from '@/components/VoiceButton';
import { VoiceLineEditor, voiceEditorHref } from '@/components/VoiceEditors';
import { VoiceSummaryView, type VoiceEditTarget } from '@/components/VoiceSummary';
import { useDictation } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useStartVoiceWorkout } from '@/hooks/useTraining';
import { useMe, useVoiceCommand } from '@/lib/api';
import { setRoutineDraft } from '@/lib/routineDraft';
import { setVoiceSummary, useVoiceSummary } from '@/lib/voiceDraft';
import { openAssistantWith, openVoiceScreen } from '@/lib/voiceScreens';

/**
 * The command sheet (spec 021), opened by the microphone button of the tab screens. Where the phone
 * recognizes on the device it listens at once and sends the words by themselves after the silence, a
 * tap or 60 seconds (AC2); elsewhere, or with the permission denied, it is a field with "Enviar". The
 * command needs a connection and is never queued (AC3). Nothing is saved from here without a
 * confirmation.
 */
export default function VoiceRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <VoiceSheet profile={me.data.profile} softStop={me.data.softStop} />;
}

/** What was sent and how: the transcript stays on the sheet (AC4). */
interface Sent {
  text: string;
  inputMode: VoiceInputMode;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** The device's clock as `HH:MM`: it picks the meal when none is said (AC5). */
const clockTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function VoiceSheet({ profile, softStop }: { profile: Profile; softStop: SoftStopStatus | null }) {
  const { t, locale } = useI18n();
  const c = t.voice.command;
  const router = useRouter();
  const online = useOnline();
  const today = useToday();
  const paths = useSoftStop(softStop);
  const command = useVoiceCommand();
  const startVoiceWorkout = useStartVoiceWorkout();
  const [text, setText] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const summary = useVoiceSummary();
  const hideNumbers = profile.safetyFlags.includes('ed_soft_stop');
  /** The line whose editor is open in place of the sheet (D9). */
  const [editing, setEditing] = useState<VoiceEditTarget | null>(null);

  // The summary lives while the sheet is open (D9): closing it drops the summary.
  useEffect(() => () => setVoiceSummary(null), []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const send = (value: string, inputMode: VoiceInputMode) => {
    const trimmed = value.trim();
    if (trimmed.length < VOICE_COMMAND_LIMITS.textMin) {
      setTooShort(true);
      return;
    }
    // Offline the text stays in the field under the notice (AC3).
    if (!online) return;
    setSent({ text: trimmed, inputMode });
    setVoiceSummary(null);
    command.mutate(
      { text: trimmed, locale, inputMode, localDate: today, localTime: clockTime(new Date()) },
      { onSuccess: (answer) => setVoiceSummary(answer.status === 'draft' ? answer : null) },
    );
  };

  const dictation = useDictation({
    value: text,
    onChange: (value) => {
      setText(value);
      setTooShort(false);
    },
    maxLength: VOICE_COMMAND_LIMITS.textMax,
    disabled: sent !== null,
    // The words go by themselves once listening ends (AC2); nothing heard leaves the field.
    onFinish: (heard) => {
      if (heard !== null) send(heard, 'voice');
    },
  });

  // The button's tap starts listening at once where the phone can (AC2), once per opening.
  const started = useRef(false);
  const { availability, toggle } = dictation;
  useEffect(() => {
    if (started.current || availability === null) return;
    started.current = true;
    if (availability === 'available') toggle();
  }, [availability, toggle]);

  const correct = () => {
    if (!sent) return;
    command.reset();
    setVoiceSummary(null);
    setText(sent.text);
    setSent(null);
  };

  const retry = () => {
    if (sent) send(sent.text, sent.inputMode);
  };

  const response = command.data;
  const openUndo = () =>
    router.replace({ pathname: '/settings/numbers', params: { kind: 'undo' } });

  const sheet = (
    <Screen
      testID="voice-sheet"
      footer={
        sent === null ? (
          <VoiceInput
            text={text}
            onChange={(value) => {
              setText(value);
              setTooShort(false);
            }}
            onSend={() => send(text, 'text')}
            online={online}
            tooShort={tooShort}
            dictation={dictation}
          />
        ) : undefined
      }
    >
      <View style={styles.header}>
        <AppText variant="subtitle" accessibilityRole="header" style={styles.flex}>
          {c.title}
        </AppText>
        <Button variant="ghost" label={c.close} onPress={close} testID="voice-close" />
      </View>
      {sent === null ? (
        dictation.listening ? null : (
          <VoiceExamples />
        )
      ) : (
        <>
          <VoiceTranscript text={sent.text} inputMode={sent.inputMode} onCorrect={correct} />
          {command.isPending ? (
            <VoiceWaiting />
          ) : command.isError ? (
            <VoiceFailure failure={voiceCommandFailure(command.error)} onRetry={retry} />
          ) : response?.status === 'navigate' ? (
            <VoiceNavigate
              screen={response.screen}
              onOpen={() => openVoiceScreen(router, response.screen)}
            />
          ) : response?.status === 'question' ? (
            <VoiceQuestion onAsk={() => openAssistantWith(router, response.text)} />
          ) : response?.status === 'unclear' ? (
            <VoiceUnclear reason={response.reason} />
          ) : response?.status === 'safety' ? (
            <VoiceSafety kind={response.kind} onUndo={paths?.undo ? openUndo : undefined} />
          ) : response?.status === 'draft' && summary ? (
            <VoiceSummaryView
              summary={summary}
              today={today}
              units={profile.units}
              hideNumbers={hideNumbers}
              onEdit={(target) => {
                const row = summary.rows.find((r) => r.key === target.key);
                const href = row ? voiceEditorHref(row.op, row.key) : null;
                if (!href) return setEditing(target);
                // The session and routine editors open on the line's draft (D26, D27).
                if (row?.op.kind === 'log_workout') startVoiceWorkout(row.op);
                if (row?.op.kind === 'edit_routine') setRoutineDraft(row.op.after);
                router.push(href);
              }}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
  return editing && summary ? (
    <VoiceLineEditor
      summary={summary}
      target={editing}
      today={today}
      units={profile.units}
      hideNumbers={hideNumbers}
      showNumbers={showsFoodNumbers(profile.safetyFlags)}
      onClose={() => setEditing(null)}
      fallback={sheet}
    />
  ) : (
    sheet
  );
}

/**
 * The field of the sheet (AC2, AC3): the words as they are recognized while listening, with "Parar";
 * otherwise the text to write or correct, "Hablar" where the phone recognizes on the device, and
 * "Enviar". It sits in the footer, above the keyboard.
 */
function VoiceInput({
  text,
  onChange,
  onSend,
  online,
  tooShort,
  dictation,
}: {
  text: string;
  onChange: (value: string) => void;
  onSend: () => void;
  online: boolean;
  tooShort: boolean;
  dictation: ReturnType<typeof useDictation>;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const c = t.voice.command;
  const voice = showsDictation(dictation);
  const { listening } = dictation;
  return (
    <View style={styles.group}>
      {!online ? <Notice tone="info" message={c.offline} testID="voice-offline" /> : null}
      <DictationNotice dictation={dictation} />
      {listening ? (
        <View style={styles.listening} role="status" testID="voice-listening">
          <AppText variant="label">{c.listening}</AppText>
          <AppText tone="muted" variant="caption">
            {c.listeningHint}
          </AppText>
        </View>
      ) : null}
      <TextField
        label={c.field}
        placeholder={c.placeholder}
        value={text}
        onChangeText={onChange}
        maxLength={VOICE_COMMAND_LIMITS.textMax}
        multiline
        editable={!listening}
        error={tooShort ? c.tooShort : null}
        inputStyle={styles.input}
        testID="voice-field"
      />
      <View style={styles.actions}>
        {listening ? (
          <Button
            label={c.stop}
            accessibilityLabel={c.stopA11y}
            onPress={dictation.toggle}
            testID="voice-stop"
          />
        ) : (
          <>
            {voice ? (
              <Button
                variant="secondary"
                label={c.speak}
                accessibilityLabel={c.speakA11y}
                icon={<MicrophoneIcon color={colors.text} size={18} />}
                onPress={dictation.toggle}
                disabled={dictation.disabled}
                testID="voice-speak"
              />
            ) : null}
            <Button
              label={c.send}
              accessibilityLabel={c.sendA11y}
              onPress={onSend}
              disabled={!online}
              testID="voice-send"
            />
          </>
        )}
      </View>
      <AppText variant="caption" tone="muted" testID="voice-hint">
        {voice ? c.voiceHint : c.hint}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  group: { gap: tokens.space.sm },
  listening: { gap: tokens.space.xs },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.space.sm,
    justifyContent: 'flex-end',
  },
  input: { minHeight: tokens.layout.minTouchTarget * 2, maxHeight: 160, textAlignVertical: 'top' },
});
