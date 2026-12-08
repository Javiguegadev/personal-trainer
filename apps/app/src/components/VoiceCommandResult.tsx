import {
  VOICE_COMMAND_LIMITS,
  type VoiceCommandResponse,
  type VoiceInputMode,
  type VoiceScreenKey,
} from '@pt/contracts';
import type { VoiceCommandFailure } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { FixedReply } from './FixedReply';
import { Notice } from './Notice';
import { SupportReply } from './SupportReply';
import { WaitingSteps } from './WaitingSteps';

/**
 * The steps of a command's wait (spec 021 AC4, as spec 019): the model reads the command, then the
 * tools look the foods and items up, then `core` prepares the summary. The last stays until the answer.
 */
const VOICE_WAITING_STEPS = [
  { key: 'understanding', afterMs: 0 },
  { key: 'searching', afterMs: 2000 },
  { key: 'preparing', afterMs: 5000 },
] as const;

export function VoiceWaiting() {
  const { t } = useI18n();
  const c = t.voice.command;
  return (
    <WaitingSteps
      steps={VOICE_WAITING_STEPS.map((s) => ({ ...s, label: c.waiting[s.key] }))}
      label={c.sending}
      testID="voice-waiting"
      stepTestID={(key) => `voice-waiting-${key}`}
    />
  );
}

/**
 * What was sent, always on the sheet (AC4): "Has dicho" / "Has escrito" and the text, with "Corregir",
 * which puts it back in the field to edit and send again.
 */
export function VoiceTranscript({
  text,
  inputMode,
  onCorrect,
}: {
  text: string;
  inputMode: VoiceInputMode;
  onCorrect: () => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const c = t.voice.command;
  return (
    <View
      style={[styles.transcript, { backgroundColor: colors.surfaceMuted }]}
      testID="voice-transcript"
    >
      <View style={styles.flex}>
        <AppText variant="caption" tone="muted">
          {inputMode === 'voice' ? c.said : c.typed}
        </AppText>
        <AppText testID="voice-transcript-text">{text}</AppText>
      </View>
      <Button
        variant="ghost"
        label={c.correct}
        accessibilityLabel={c.correctA11y}
        onPress={onCorrect}
        testID="voice-correct"
      />
    </View>
  );
}

/**
 * "Te llevo a «Privacidad y datos»" (AC11): the screen opens by itself after a second, or on "Abrir".
 * A sensitive action is only ever this: the command opens its screen and does nothing there.
 */
export function VoiceNavigate({ screen, onOpen }: { screen: VoiceScreenKey; onOpen: () => void }) {
  const { t, format } = useI18n();
  const c = t.voice.command;
  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  });
  useEffect(() => {
    const timer = setTimeout(() => open.current(), VOICE_COMMAND_LIMITS.navigateDelayMs);
    return () => clearTimeout(timer);
  }, [screen]);
  return (
    <View style={styles.group} testID={`voice-navigate-${screen}`}>
      <AppText role="status" accessibilityLiveRegion="polite">
        {format(c.navigate, { screen: c.screens[screen] })}
      </AppText>
      <View style={styles.actions}>
        <Button label={c.open} onPress={onOpen} testID="voice-navigate-open" />
      </View>
    </View>
  );
}

/** A question (AC12): the assistant answers it, with the text in its field, sent only by a tap. */
export function VoiceQuestion({ onAsk }: { onAsk: () => void }) {
  const { t } = useI18n();
  const c = t.voice.command;
  return (
    <View style={styles.group} testID="voice-question">
      <AppText>{c.question}</AppText>
      <View style={styles.actions}>
        <Button label={c.askAssistant} onPress={onAsk} testID="voice-ask-assistant" />
      </View>
    </View>
  );
}

/** Two commands that work, while nothing has been sent yet. */
export function VoiceExamples() {
  const { t } = useI18n();
  const c = t.voice.command;
  return (
    <View style={styles.group} testID="voice-examples">
      <AppText tone="muted">{c.examplesTitle}</AppText>
      <AppText>{c.examples.meal}</AppText>
      <AppText>{c.examples.plan}</AppText>
    </View>
  );
}

/** "No te he entendido" with the reason and two examples of what works (AC13). */
export function VoiceUnclear({
  reason,
}: {
  reason: Extract<VoiceCommandResponse, { status: 'unclear' }>['reason'];
}) {
  const { t } = useI18n();
  const c = t.voice.command;
  return (
    <Notice tone="info" title={c.unclearTitle} testID={`voice-unclear-${reason}`}>
      <View style={styles.group}>
        <AppText>{c.unclear[reason]}</AppText>
        <AppText tone="muted">{c.examplesTitle}</AppText>
        <AppText>{c.examples.meal}</AppText>
        <AppText>{c.examples.plan}</AppText>
      </View>
    </Notice>
  );
}

/**
 * A safety term in the command (AC23): the assistant's own fixed reply and resources, crisis first;
 * no draft. "No me refería a eso" (spec 017) sits under it while that way out is open.
 */
export function VoiceSafety({
  kind,
  onUndo,
}: {
  kind: Extract<VoiceCommandResponse, { status: 'safety' }>['kind'];
  onUndo: (() => void) | undefined;
}) {
  return (
    <View testID={`voice-safety-${kind}`}>
      {kind === 'pregnancy' ? (
        <FixedReply kind="pregnancy" />
      ) : (
        <SupportReply kind={kind} onUndo={onUndo} />
      )}
    </View>
  );
}

/**
 * Why a command got no answer (AC19): the daily cap and an unavailable model offer the taps of each
 * screen; a lost connection or another failure can be sent again.
 */
export function VoiceFailure({
  failure,
  onRetry,
}: {
  failure: VoiceCommandFailure;
  onRetry: () => void;
}) {
  const { t, format } = useI18n();
  const c = t.voice.command;
  const retry = failure === 'network' || failure === 'other';
  return (
    <Notice
      tone="warning"
      message={format(c.failures[failure], { max: String(VOICE_COMMAND_LIMITS.perDay) })}
      testID={`voice-failure-${failure}`}
    >
      {retry ? (
        <View style={styles.actions}>
          <Button variant="secondary" label={c.retry} onPress={onRetry} testID="voice-retry" />
        </View>
      ) : null}
    </Notice>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: tokens.space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  transcript: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    borderRadius: tokens.radius.md,
    paddingLeft: tokens.space.md,
    paddingVertical: tokens.space.sm,
  },
});
