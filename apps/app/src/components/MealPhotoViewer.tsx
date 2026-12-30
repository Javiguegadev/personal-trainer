import type { MealPhoto } from '@pt/contracts';
import { formatWeekdayLongDay } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/hooks/useI18n';
import { useMealPhotoName } from '@/hooks/useMealPhotoName';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useMealPhotoWrites } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { clearPhotoCache } from '@/lib/photoCache';
import { AppText } from './AppText';
import { Button } from './Button';
import { MealPhotoImage } from './MealPhotoImage';
import { Notice } from './Notice';
import { RoundButton } from './RoundButton';

/** A photo full screen, with its meal, its day and "Quitar foto", which asks once (spec 043 AC6, AC7). */
export function MealPhotoViewer({ photo, onClose }: { photo: MealPhoto; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const { nameOf } = useMealPhotoName();
  const { remove } = useMealPhotoWrites();
  const [asking, setAsking] = useState(false);
  const p = t.food.photos;

  const removePhoto = () =>
    remove.mutate(photo.id, {
      onSuccess: () => {
        clearPhotoCache();
        onClose();
      },
    });

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View
        style={[
          styles.screen,
          {
            backgroundColor: colors.background,
            paddingTop: insets.top + tokens.space.md,
            paddingBottom: insets.bottom + tokens.space.md,
          },
        ]}
        testID="meal-photo-viewer"
      >
        <View style={styles.header}>
          <View style={styles.grow}>
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {t.food.meals[photo.mealType]}
            </AppText>
            <AppText tone="muted">{formatWeekdayLongDay(photo.localDate, locale)}</AppText>
          </View>
          <RoundButton icon="close" label={p.close} onPress={onClose} testID="meal-photo-close" />
        </View>
        <View
          style={styles.picture}
          accessible
          accessibilityRole="image"
          accessibilityLabel={nameOf(photo, 0, 1)}
        >
          <MealPhotoImage photo={photo} fit="contain" />
        </View>
        {remove.isError ? <Notice tone="danger" message={errorMessage(remove.error, t)} /> : null}
        {online ? null : (
          <AppText variant="caption" tone="muted">
            {p.needsConnection}
          </AppText>
        )}
        {asking ? (
          <Notice tone="warning" message={p.removeQuestion} testID="meal-photo-remove-question">
            <View style={styles.actions}>
              <Button
                variant="danger"
                label={p.remove}
                onPress={removePhoto}
                loading={remove.isPending}
                disabled={!online}
                testID="meal-photo-remove-confirm"
              />
              <Button
                variant="ghost"
                label={t.food.portion.cancel}
                onPress={() => setAsking(false)}
              />
            </View>
          </Notice>
        ) : (
          <Button
            variant="secondary"
            label={p.remove}
            onPress={() => setAsking(true)}
            disabled={!online}
            testID="meal-photo-remove"
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: tokens.space.md, gap: tokens.space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  grow: { flex: 1 },
  picture: { flex: 1, borderRadius: tokens.radius.lg, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
