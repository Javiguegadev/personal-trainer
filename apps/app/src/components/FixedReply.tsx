import type { AssistantAction, AssistantReplyKind } from '@pt/contracts';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';

export type FixedReplyKind = Exclude<AssistantReplyKind, 'answer' | 'support' | 'crisis'>;

/**
 * A reply worded by the app, never by the model (spec 015 AC6, AC7, AC9, AC12): no source yet, an answer
 * that failed the checks, medical, data entry, out of scope and pregnancy. The coach answers about more
 * than the assistant, so its "out of scope" is another text, and one with a button to the screen that
 * does what was asked says where that is (spec 033 AC14).
 */
export function FixedReply({
  kind,
  coach = false,
  actions = [],
}: {
  kind: FixedReplyKind;
  coach?: boolean;
  actions?: readonly AssistantAction[];
}) {
  const { t } = useI18n();
  const a = t.assistant;
  const goTo: Partial<Record<AssistantAction, string>> = a.coach.goTo;
  const text =
    coach && kind === 'out_of_scope'
      ? (actions.map((action) => goTo[action]).find((where) => where !== undefined) ??
        a.coach.outOfScope)
      : a.replies[kind];
  return <AppText testID={`ask-reply-${kind}`}>{text}</AppText>;
}
