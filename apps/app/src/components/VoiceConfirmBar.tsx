import type { VoiceConfirmPending } from '@pt/core';
import { tokens } from '@pt/ui';
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from '@/hooks/useAccessibilityPrefs';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';
import { MicrophoneIcon } from './VoiceButton';

/**
 * The footer of a command's summary (spec 021 AC15, AC17, AC18): the single listen for a yes or a no,
 * what "Confirmar" waits for, and "Confirmar" and "Cancelar". It sits above the keyboard.
 */
export function VoiceConfirmBar({
  listening,
  review,
  pending,
  weekOffline,
  weekFailed,
  applying,
  onConfirm,
  onCancel,
}: {
  listening: boolean;
  /** A doubtful value or pain: confirmed by a tap after checking the screen (D14). */
  review: boolean;
  pending: VoiceConfirmPending | null;
  /** The summary changes the week and the phone is offline (D6). */
  weekOffline: boolean;
  /** The week could not be saved, so nothing was (D28). */
  weekFailed: boolean;
  applying: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const c = t.voice.command;
  return (
    <View style={styles.bar}>
      {listening ? <ConfirmListening /> : null}
      {weekFailed ? (
        <Notice tone="danger" message={c.weekFailed} testID="voice-week-failed" />
      ) : null}
      {weekOffline ? (
        <Notice tone="info" message={c.weekOffline} testID="voice-week-offline" />
      ) : null}
      {pending ? (
        <AppText variant="caption" tone="muted" testID={`voice-pending-${pending}`}>
          {c.pending[pending]}
        </AppText>
      ) : review ? (
        <AppText variant="caption" tone="muted" testID="voice-review-hint">
          {c.reviewHint}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        <Button variant="ghost" label={c.cancel} onPress={onCancel} testID="voice-cancel" />
        <Button
          label={applying ? c.applying : c.confirm}
          onPress={onConfirm}
          disabled={pending !== null || weekOffline || applying}
          loading={applying}
          testID="voice-confirm"
        />
      </View>
    </View>
  );
}

/** "Di «sí» o «no»" with a pulsing microphone (still with reduced motion). */
function ConfirmListening() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return (
    <View style={styles.listening} role="status" testID="voice-confirm-listening">
      <Animated.View
        style={[styles.mic, { backgroundColor: colors.primary, opacity: pulse }]}
        importantForAccessibility="no-hide-descendants"
      >
        <MicrophoneIcon color={colors.onPrimary} size={20} />
      </Animated.View>
      <View style={styles.flex}>
        <AppText variant="label">{t.voice.command.confirmListening}</AppText>
        <AppText variant="caption" tone="muted">
          {t.voice.command.confirmListeningHint}
        </AppText>
      </View>
    </View>
  );
}

const MIC = 36;

const styles = StyleSheet.create({
  bar: { gap: tokens.space.sm },
  flex: { flex: 1 },
  listening: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  mic: {
    width: MIC,
    height: MIC,
    borderRadius: tokens.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.space.sm,
    justifyContent: 'flex-end',
  },
});
