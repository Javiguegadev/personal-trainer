import { canTrainNormally, type LiveSession } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useReadinessText } from '@/hooks/useReadinessText';
import { dispatchSession, type SessionSlot } from '@/lib/liveSession';
import { Button } from './Button';
import { Notice } from './Notice';
import { AskWhySession } from './ReadinessLine';

/**
 * The reason a live session was lightened (spec 011 AC8): "Has dormido poco: hoy una serie menos por
 * ejercicio · Entrenar normal". "Entrenar normal" puts back what was removed (the sets already done
 * stay) and hides the line. A session with nothing removed shows only the reason. "¿Por qué?" opens
 * the assistant (spec 015 AC1).
 */
export function ReadinessBanner({ slot, session }: { slot: SessionSlot; session: LiveSession }) {
  const { t } = useI18n();
  const text = useReadinessText();
  const readiness = session.readiness;
  if (!readiness) return null;
  const r = t.readiness;
  return (
    <Notice tone="info" message={text.banner(readiness)} testID="readiness-banner">
      <View style={styles.actions}>
        {canTrainNormally(session) ? (
          <Button
            variant="secondary"
            label={r.trainNormally}
            accessibilityHint={r.trainNormallyHint}
            onPress={() => dispatchSession(slot, { type: 'trainNormally' })}
            testID="readiness-train-normally"
          />
        ) : null}
        <AskWhySession />
      </View>
    </Notice>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.space.sm },
});
