import { StyleSheet, View } from 'react-native';
import { tokens } from '@pt/ui';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';
import { SupportResources } from './SafetyNotices';

/**
 * The reply to an eating-disorder or self-harm signal (spec 015 AC11): never AI text. For self-harm the
 * crisis message with the emergency numbers comes first; both end with the support resources. Under
 * them, on the latest such reply and while the undo is open, a quiet "No me refería a eso" opens its
 * confirmation (spec 017 AC3).
 */
export function SupportReply({
  kind,
  onUndo,
}: {
  kind: 'support' | 'crisis';
  onUndo?: (() => void) | undefined;
}) {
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
      {onUndo ? (
        <View style={styles.undo}>
          <Button
            variant="ghost"
            label={t.softStop.undo}
            onPress={onUndo}
            testID="ask-soft-stop-undo"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  undo: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
});
