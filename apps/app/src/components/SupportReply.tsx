import { StyleSheet, View } from 'react-native';
import { tokens } from '@pt/ui';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Notice } from './Notice';
import { SupportResources } from './SafetyNotices';

/**
 * The reply to an eating-disorder or self-harm signal (spec 015 AC11): never AI text. For self-harm the
 * crisis message with the emergency numbers comes first; both end with the support resources.
 */
export function SupportReply({ kind }: { kind: 'support' | 'crisis' }) {
  const { t } = useI18n();
  const replies = t.assistant.replies;
  return (
    <View style={styles.group} testID={`ask-reply-${kind}`}>
      {kind === 'crisis' ? (
        <Notice tone="danger" message={replies.crisis} testID="ask-crisis" />
      ) : (
        <AppText>{replies.support}</AppText>
      )}
      <SupportResources />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
});
