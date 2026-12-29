import type { Profile } from '@pt/contracts';
import { healthReadTypes } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { useHealthSyncInput } from '@/hooks/useHealthSync';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { deviceHealthPlatform } from '@/lib/health/source';
import { updateHealthState, useHealthState } from '@/lib/health/state';
import { allowMoreHealth, healthMoreToAllow } from '@/lib/health/sync';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Notice } from './Notice';

/** What this connection could also read (spec 040 AC2), or null. */
export function useHealthMore(profile: Profile) {
  const today = useToday();
  const state = useHealthState();
  if (state.platform !== deviceHealthPlatform) return null;
  return healthMoreToAllow(
    state,
    healthReadTypes({ safetyFlags: profile.safetyFlags, birthDate: profile.birthDate, today }),
  );
}

/** The same offer on Today, until "Ahora no" (AC2). */
export function useHealthMoreOffer(profile: Profile): boolean {
  const more = useHealthMore(profile);
  return !useHealthState().moreDismissed && more !== null;
}

/**
 * "Ahora también podemos leer…" with "Permitir" (spec 040 AC2), for a device connected before. Only that
 * tap opens the system sheet; the import goes on as before without it.
 */
export function HealthMoreCard({
  profile,
  onToday = false,
}: {
  profile: Profile;
  onToday?: boolean;
}) {
  const { t, format } = useI18n();
  const m = t.health.more;
  const more = useHealthMore(profile);
  const platform = useHealthCopy().platformName(useHealthState().platform);
  const input = useHealthSyncInput();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!more) return null;

  const allow = () => {
    setAsking(true);
    setFailed(false);
    void allowMoreHealth(input).then((result) => {
      setAsking(false);
      setFailed(result === 'failed');
    });
  };
  return (
    <Card title={m.title} testID="health-more">
      <AppText>{format(more.heart ? m.text : m.textDistance, { platform })}</AppText>
      {failed ? (
        <Notice tone="danger" message={format(t.health.connectFailed, { platform })} />
      ) : null}
      <View style={styles.actions}>
        <Button
          variant="primary"
          label={m.allow}
          onPress={allow}
          loading={asking}
          testID="health-more-allow"
        />
        {onToday ? (
          <Button
            variant="ghost"
            label={t.health.todayCard.later}
            onPress={() => updateHealthState({ moreDismissed: true })}
            testID="health-more-later"
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
