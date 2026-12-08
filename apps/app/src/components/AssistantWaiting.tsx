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

/** The reply while the question is answered (spec 019 AC1, AC2): screen readers hear "Pensando…". */
export function AssistantWaiting() {
  const { t } = useI18n();
  return (
    <WaitingSteps
      steps={WAITING_STEPS.map((s) => ({ ...s, label: t.assistant.waiting[s.key] }))}
      label={t.assistant.sending}
      testID="ask-sending"
      stepTestID={(key) => `ask-waiting-${key}`}
    />
  );
}
