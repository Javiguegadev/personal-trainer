import { tokens } from '@pt/ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

/**
 * The steps the wait goes through (spec 019 AC1), in the order they really happen: the API reads the
 * person's data, then the model reads the guidelines and prepares the answer. Timed here (the API
 * sends no progress); the last one stays until the reply arrives.
 */
export const WAITING_STEPS = [
  { key: 'reading', afterMs: 0 },
  { key: 'guidelines', afterMs: 2000 },
  { key: 'preparing', afterMs: 5000 },
] as const;

/**
 * The reply while the question is answered (spec 019 AC1, AC2): an activity indicator and a status
 * line that changes with the steps. Screen readers hear "Pensando…" once: the changing line is hidden
 * from them, so the live region around it never repeats.
 */
export function AssistantWaiting() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const [step, setStep] = useState(0);

  useEffect(() => {
    const timers = WAITING_STEPS.slice(1).map((s, index) =>
      setTimeout(() => setStep(index + 1), s.afterMs),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const current = WAITING_STEPS[step] ?? WAITING_STEPS[0];
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={t.assistant.sending}
      testID="ask-sending"
    >
      <ActivityIndicator color={colors.primary} />
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <AppText tone="muted" testID={`ask-waiting-${current.key}`}>
          {t.assistant.waiting[current.key]}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
});
