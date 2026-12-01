import type { AssistantReplyKind } from '@pt/contracts';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';

export type FixedReplyKind = Exclude<AssistantReplyKind, 'answer' | 'support' | 'crisis'>;

/**
 * A reply worded by the app, never by the model (spec 015 AC6, AC7, AC9, AC12): no source yet, an answer
 * that failed the checks, medical, data entry, out of scope and pregnancy.
 */
export function FixedReply({ kind }: { kind: FixedReplyKind }) {
  const { t } = useI18n();
  return <AppText testID={`ask-reply-${kind}`}>{t.assistant.replies[kind]}</AppText>;
}
