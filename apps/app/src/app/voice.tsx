import {
  VOICE_COMMAND_LIMITS,
  type Profile,
  type SoftStopStatus,
  type VoiceCommandResponse,
  type VoiceInputMode,
} from '@pt/contracts';
import { voiceCommandFailure } from '@pt/api-client';
import {
  savedWorkouts,
  shouldListenForConfirm,
  shouldSpeakSummary,
  showsFoodNumbers,
  spokenSummary,
  voiceChangeCount,
  voiceConfirmPending,
  voiceListenMode,
  voiceNeedsConnection,
  workoutRecords,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { VoiceConfirmBar } from '@/components/VoiceConfirmBar';
import { VoiceLineEditor, voiceEditorHref } from '@/components/VoiceEditors';
import { VoiceSummaryView, type VoiceEditTarget } from '@/components/VoiceSummary';
import { useScreenReader } from '@/hooks/useAccessibilityPrefs';
import { useConfirmListen } from '@/hooks/useConfirmListen';
import { useDictation } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useSoftStop } from '@/hooks/useSoftStop';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useExerciseLookups, useStartVoiceWorkout } from '@/hooks/useTraining';
import { useApplyVoiceCommand, useMe, useVoiceCommand } from '@/lib/api';
import { newId } from '@/lib/id';
import { setRoutineDraft } from '@/lib/routineDraft';
import { draftStart } from '@/lib/trainingTime';
import { speaker } from '@/lib/voice/speaker';
import {
  readVoiceSummary,
  setVoiceSummary,
  useVoiceSummary,
  type VoiceSummary,
} from '@/lib/voiceDraft';
import { useSpeakSummary } from '@/lib/voicePrefs';
import { offerRecordToast } from '@/lib/recordToast';
import { openAssistantWith, openVoiceScreen } from '@/lib/voiceScreens';
import { offerVoiceUndo } from '@/lib/voiceUndo';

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

type Draft = Extract<VoiceCommandResponse, { status: 'draft' }>;

/** The summary as the command's answer, to ask `core` what to listen for (D14). */
const asDraft = (summary: VoiceSummary): Draft => ({
  status: 'draft',
  operations: summary.rows.map((row) => row.op),
  candidates: summary.choices.map((choice) => choice.candidates),
  dropped: summary.dropped,
  painMentioned: summary.painMentioned,
});

function VoiceSheet({ profile, softStop }: { profile: Profile; softStop: SoftStopStatus | null }) {
  const { t, locale } = useI18n();
  const c = t.voice.command;
  const router = useRouter();
  const online = useOnline();
  const today = useToday();
  const paths = useSoftStop(softStop);
  const command = useVoiceCommand();
  const startVoiceWorkout = useStartVoiceWorkout();
  const { statsList } = useExerciseLookups();
  const [text, setText] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const summary = useVoiceSummary();
  const hideNumbers = profile.safetyFlags.includes('ed_soft_stop');
  /** The line whose editor is open in place of the sheet (D9). */
  const [editing, setEditing] = useState<VoiceEditTarget | null>(null);
  const apply = useApplyVoiceCommand();
  const speakSetting = useSpeakSummary();
  const screenReader = useScreenReader();
  const confirmListen = useConfirmListen();
  const [applying, setApplying] = useState(false);
  const [weekFailed, setWeekFailed] = useState(false);
  /** The summary read aloud and listened for (AC16, AC17): any change to it stops both. */
  const flowFor = useRef<VoiceSummary | null>(null);

  // The summary lives while the sheet is open (D9): closing it drops the summary and the voice.
  useEffect(
    () => () => {
      speaker.stop();
      setVoiceSummary(null);
    },
    [],
  );

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const { cancel: cancelListen } = confirmListen;
  const stopVoice = useCallback(() => {
    flowFor.current = null;
    speaker.stop();
    cancelListen();
  }, [cancelListen]);

  // A tap that changes the summary ("Quitar", "¿Cuál?", an edit) stops the reading and the listen.
  useEffect(() => {
    if (flowFor.current !== null && summary !== flowFor.current) stopVoice();
  }, [summary, stopVoice]);

  /**
   * "Confirmar" (AC18), by a tap or a spoken yes: the writes of the summary in order through the
   * existing mutations, then the sheet closes onto the tab with "Deshacer". A week change is saved
   * first and online (D6, D28): if it fails nothing is written and the sheet says so.
   */
  const confirm = () => {
    const current = readVoiceSummary();
    if (!current || applying) return;
    const operations = current.rows.map((row) => row.op);
    const pending = voiceConfirmPending({
      rows: current.rows.map((row) => ({
        op: row.op,
        confirmed: current.confirmed[row.key] ?? [],
      })),
      openChoices: current.choices.length,
    });
    if (pending !== null || (voiceNeedsConnection(operations) && !online)) return;
    stopVoice();
    setWeekFailed(false);
    setApplying(true);
    const now = new Date();
    const applied = apply.apply(operations, {
      recordedAt: now.toISOString(),
      today,
      locale,
      newId,
      startedAt: (day, time) => draftStart(day, time, today, now),
    });
    // Against the bests before the save, as a past session's (spec 024 AC4).
    const records = workoutRecords(statsList, savedWorkouts(applied.writes));
    applied.done.then(
      () => {
        offerRecordToast(records);
        offerVoiceUndo({
          count: voiceChangeCount(operations),
          undo: applied.undo,
          locale,
          failed: false,
        });
        close();
      },
      () => {
        setApplying(false);
        setWeekFailed(true);
      },
    );
  };
  // The spoken yes arrives later: it runs the latest "Confirmar".
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  });

  /**
   * After a summary (AC16, AC17, D29): the phone reads it for a spoken command with the setting on and
   * no screen reader, then listens once for a yes or a no; read or not, it listens only after a spoken
   * command with nothing to choose or check.
   */
  const afterSummary = (draft: Draft, inputMode: VoiceInputMode) => {
    if (draft.operations.length + draft.candidates.length === 0) return;
    const mode = voiceListenMode(draft);
    const voiceLocale = dictation.locale;
    flowFor.current = readVoiceSummary();
    const listens =
      voiceLocale !== null &&
      dictation.availability === 'available' &&
      shouldListenForConfirm({ inputMode, mode, screenReaderOn: screenReader });
    const listen = () => {
      if (!listens || flowFor.current === null || flowFor.current !== readVoiceSummary()) return;
      void confirmListen.listen(voiceLocale, locale, (answer) => {
        if (answer === 'yes') confirmRef.current();
        else if (answer === 'no') close();
      });
    };
    if (shouldSpeakSummary({ inputMode, settingOn: speakSetting, screenReaderOn: screenReader })) {
      speaker.speak(spokenSummary(draft.operations, { locale, today, mode }), voiceLocale, listen);
    } else {
      listen();
    }
  };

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
    setWeekFailed(false);
    command.mutate(
      { text: trimmed, locale, inputMode, localDate: today, localTime: clockTime(new Date()) },
      {
        onSuccess: (answer) => {
          setVoiceSummary(answer.status === 'draft' ? answer : null);
          if (answer.status === 'draft') afterSummary(answer, inputMode);
        },
      },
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
    stopVoice();
    setWeekFailed(false);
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
  const showsSummary = sent !== null && response?.status === 'draft' && summary !== null;
  const operations = summary?.rows.map((row) => row.op) ?? [];
  const pending = summary
    ? voiceConfirmPending({
        rows: summary.rows.map((row) => ({
          op: row.op,
          confirmed: summary.confirmed[row.key] ?? [],
        })),
        openChoices: summary.choices.length,
      })
    : null;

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
        ) : showsSummary && summary ? (
          <VoiceConfirmBar
            listening={confirmListen.listening}
            review={voiceListenMode(asDraft(summary)) === 'review'}
            pending={pending}
            weekOffline={voiceNeedsConnection(operations) && !online}
            weekFailed={weekFailed}
            applying={applying}
            onConfirm={confirm}
            onCancel={close}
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
                stopVoice();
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
