import { tokens } from '@pt/ui';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

export interface WaitingStep {
  key: string;
  /** When the step's line shows, counted from the start of the wait. */
  afterMs: number;
  label: string;
}

/**
 * A wait in steps (spec 019 AC1, AC2): an activity indicator and a status line that changes with the
 * steps, timed here (the API sends no progress); the last one stays until the answer arrives. Screen
 * readers hear `label` once: the changing line is hidden from them, so the live region never repeats.
 */
export function WaitingSteps({
  steps,
  label,
  testID,
  stepTestID,
}: {
  steps: readonly WaitingStep[];
  label: string;
  testID: string;
  /** The status line's test id, from its step's key. */
  stepTestID: (key: string) => string;
}) {
  const { colors } = useTheme();
  const [step, setStep] = useState(0);

  // Timed once per schedule: a new array of the same steps (labels) does not restart the wait.
  const schedule = steps.map((s) => s.afterMs).join(',');
  useEffect(() => {
    const timers = schedule
      .split(',')
      .slice(1)
      .map((afterMs, index) => setTimeout(() => setStep(index + 1), Number(afterMs)));
    return () => timers.forEach(clearTimeout);
  }, [schedule]);

  const current = steps[step] ?? steps[0];
  return (
    <View style={styles.row} accessible accessibilityLabel={label} testID={testID}>
      <ActivityIndicator color={colors.primary} />
      {current ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AppText tone="muted" testID={stepTestID(current.key)}>
            {current.label}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
});
