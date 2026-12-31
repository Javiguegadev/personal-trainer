import { StyleSheet, View } from 'react-native';
import { tokens } from '@pt/ui';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useMealPhotoSettings, useMealPhotoWrites } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Checkbox } from './Checkbox';
import { Notice } from './Notice';

/**
 * "Guardar la foto con la comida" (spec 043 AC1): one switch of the account, on the draft of a plate photo
 * and in Privacidad. Nothing until its value is known.
 */
export function KeepPhotoSwitch({ note }: { note: string }) {
  const { t } = useI18n();
  const online = useOnline();
  const { data } = useMealPhotoSettings();
  const { settings } = useMealPhotoWrites();
  if (!data) return null;
  return (
    <View style={styles.wrap}>
      <Checkbox
        label={t.food.photos.keep}
        checked={data.enabled}
        disabled={!online || settings.isPending}
        onChange={(enabled) => settings.mutate(enabled)}
        testID="keep-meal-photo"
      />
      <AppText variant="caption" tone="muted">
        {note}
      </AppText>
      {settings.isError ? <Notice tone="danger" message={errorMessage(settings.error, t)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: tokens.space.xs } });
