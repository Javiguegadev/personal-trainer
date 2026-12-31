import { tokens } from '@pt/ui';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useMealPhotosAllowed } from '@/hooks/useMealPhotosAllowed';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useMealPhotoSettings, useMealPhotoWrites } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { clearPhotoCache } from '@/lib/photoCache';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { KeepPhotoSwitch } from './KeepPhotoSwitch';
import { Notice } from './Notice';

/**
 * "Fotos de tus comidas" in Privacidad (spec 043 AC11): the switch, how many are kept and "Borrar todas las
 * fotos". Where photos are not allowed only the ones from before are counted, to delete them (AC12).
 */
export function MealPhotosCard() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const allowed = useMealPhotosAllowed();
  const settings = useMealPhotoSettings();
  const { removeAll } = useMealPhotoWrites();
  const [asking, setAsking] = useState(false);
  const s = t.food.photos.settings;
  const count = settings.data?.count ?? 0;
  if (!allowed && count === 0) return null;

  let body;
  if (!settings.data) {
    body = settings.isError ? (
      <>
        <Notice tone="danger" message={s.loadError} />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void settings.refetch()}
        />
      </>
    ) : (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    );
  } else {
    body = (
      <>
        {allowed ? <KeepPhotoSwitch note={settings.data.enabled ? s.note : s.offNote} /> : null}
        <AppText testID="meal-photos-count">
          {count === 0
            ? s.none
            : count === 1
              ? s.countOne
              : format(s.countOther, { count: String(count) })}
        </AppText>
        {online ? null : (
          <AppText variant="caption" tone="muted">
            {t.food.photos.needsConnection}
          </AppText>
        )}
        {removeAll.isError ? (
          <Notice tone="danger" message={errorMessage(removeAll.error, t)} />
        ) : null}
        {count > 0 && !asking ? (
          <Button
            variant="secondary"
            label={s.removeAll}
            onPress={() => setAsking(true)}
            disabled={!online}
            testID="meal-photos-remove-all"
          />
        ) : null}
        {count > 0 && asking ? (
          <Notice tone="warning" message={s.removeQuestion} testID="meal-photos-remove-question">
            <View style={styles.actions}>
              <Button
                variant="danger"
                label={s.removeAll}
                onPress={() =>
                  removeAll.mutate(undefined, {
                    onSuccess: () => {
                      clearPhotoCache();
                      setAsking(false);
                    },
                  })
                }
                loading={removeAll.isPending}
                disabled={!online}
                testID="meal-photos-remove-all-confirm"
              />
              <Button
                variant="ghost"
                label={t.food.portion.cancel}
                onPress={() => setAsking(false)}
              />
            </View>
          </Notice>
        ) : null}
      </>
    );
  }
  return (
    <Card title={s.title} testID="meal-photos-card">
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
