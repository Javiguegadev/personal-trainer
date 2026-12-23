import type { CoachStep } from '@pt/contracts';
import { useI18n } from '@/hooks/useI18n';
import { WaitingSteps } from './WaitingSteps';

/**
 * The steps the wait goes through (spec 019 AC1), in the order they really happen: the API reads the
 * person's data, then the model reads the guidelines and prepares the answer. The last one stays until
 * the reply arrives.
 */
export const WAITING_STEPS = [
  { key: 'reading', afterMs: 0 },
  { key: 'guidelines', afterMs: 2000 },
  { key: 'preparing', afterMs: 5000 },
] as const;

/**
 * The reply while the question is answered (spec 019 AC1, AC2): screen readers hear "Pensando…" once.
 * With the coach, the line is what it is really doing (`step`, spec 033 AC15), not a timed one.
 */
export function AssistantWaiting({ step }: { step?: CoachStep | undefined }) {
  const { t } = useI18n();
  if (step) {
    return (
      <WaitingSteps
        steps={[{ key: step, afterMs: 0, label: t.assistant.steps[step] }]}
        label={t.assistant.sending}
        testID="ask-sending"
        stepTestID={(key) => `ask-step-${key}`}
      />
    );
  }
  return (
    <WaitingSteps
      steps={WAITING_STEPS.map((s) => ({ ...s, label: t.assistant.waiting[s.key] }))}
      label={t.assistant.sending}
      testID="ask-sending"
      stepTestID={(key) => `ask-waiting-${key}`}
    />
  );
}
