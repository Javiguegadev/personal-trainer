import type { AiJobStep } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';
import { Screen } from './Screen';

interface MealPlanAiWaitingProps {
  /** The job's real step (spec 028 AC3); `reading` until the job is known. */
  step: AiJobStep;
  /** The start found a menu already being prepared (409 `job_running`): that one is shown. */
  joined: boolean;
  /** The job cannot be read now: it keeps running, and the free menu is offered meanwhile (AC12). */
  offline: boolean;
  /** Null until the job is known (the start is still on its way). */
  onCancel: (() => void) | null;
  cancelling: boolean;
  cancelError: boolean;
  /** Null for a job opened from Today: its request is not on the device. */
  onWithoutAi: (() => void) | null;
  /** Closes the screen; the job keeps running and Today tells when it is ready. */
  onLeave: () => void;
}

/**
 * The wait of the AI menu (spec 025 part c, as spec 019's): an activity indicator and the job's step,
 * "Seguir en Hoy" (the job keeps running), "Cancelar", and the free menu when the connection is lost. Screen readers hear the label once: the
 * changing step is hidden from them, so the live region never repeats.
 */
export function MealPlanAiWaiting({
  step,
  joined,
  offline,
  onCancel,
  cancelling,
  cancelError,
  onWithoutAi,
  onLeave,
}: MealPlanAiWaitingProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const w = t.mealPlan.ai.waiting;
  return (
    <Screen
      testID="meal-plan-ai-waiting"
      footer={
        <>
          {cancelError ? (
            <Notice tone="warning" message={w.cancelError} testID="meal-plan-ai-cancel-error" />
          ) : null}
          {offline && onWithoutAi ? (
            <Button
              variant="secondary"
              label={w.withoutAi}
              onPress={onWithoutAi}
              testID="meal-plan-ai-without"
            />
          ) : null}
          <Button
            variant="secondary"
            label={w.leave}
            onPress={onLeave}
            testID="meal-plan-ai-leave"
          />
          <Button
            variant="ghost"
            label={w.cancel}
            onPress={() => onCancel?.()}
            disabled={onCancel === null || cancelling}
            testID="meal-plan-ai-cancel"
          />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {w.title}
      </AppText>
      <View style={styles.row} accessible accessibilityLabel={w.label}>
        <ActivityIndicator color={colors.primary} />
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AppText tone="muted" testID={`meal-plan-ai-step-${step}`}>
            {w.steps[step]}
          </AppText>
        </View>
      </View>
      {joined ? (
        <AppText tone="muted" testID="meal-plan-ai-joined">
          {w.joined}
        </AppText>
      ) : null}
      {offline ? (
        <Notice tone="info" message={w.offline} testID="meal-plan-ai-offline" />
      ) : (
        <AppText tone="muted">{w.hint}</AppText>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
});
