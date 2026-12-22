import { canTrainNormally, formatShortDate, type LiveSession } from '@pt/core';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useReadinessText } from '@/hooks/useReadinessText';
import { dispatchSession, type SessionSlot } from '@/lib/liveSession';
import { Button } from './Button';
import { Notice } from './Notice';
import { AppText } from './AppText';
import { AskWhySession } from './ReadinessLine';

/**
 * The reason a live session was lightened (spec 011 AC8): "Has dormido poco: hoy una serie menos por
 * ejercicio · Entrenar normal". "Entrenar normal" puts back what was removed (the sets already done
 * stay) and hides the line. A session with nothing removed shows only the reason. "¿Por qué?" opens
 * the assistant (spec 015 AC1). In an accepted lighter week it says until when (spec 031 AC12), and
 * "Entrenar normal" undoes both.
 */
export function ReadinessBanner({ slot, session }: { slot: SessionSlot; session: LiveSession }) {
  const { t, format, locale } = useI18n();
  const text = useReadinessText();
  const { readiness, deload } = session;
  if (!readiness && !deload) return null;
  const r = t.readiness;
  return (
    <Notice
      tone="info"
      message={readiness ? text.banner(readiness) : undefined}
      testID="readiness-banner"
    >
      {deload ? (
        <AppText variant="label" weight="regular" testID="session-deload">
          {format(t.training.session.deload, { date: formatShortDate(deload.to, locale) })}
        </AppText>
      ) : null}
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
        {readiness ? <AskWhySession /> : null}
      </View>
    </Notice>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.space.sm },
});
