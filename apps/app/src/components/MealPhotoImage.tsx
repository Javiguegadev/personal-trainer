import type { MealPhoto } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

/**
 * A kept photo, filling its frame (spec 043 AC10). The device keeps it by its id, not by its link, which
 * changes every hour: seen once, it shows without a connection. One that cannot load is an empty frame.
 */
export function MealPhotoImage({
  photo,
  fit,
  onExpired,
}: {
  photo: MealPhoto;
  fit: 'cover' | 'contain';
  /** The link did not work: asks for a new one, once per link. */
  onExpired?: () => void;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const missing = photo.url === null || failedUrl === photo.url;
  return (
    <View style={[styles.frame, { backgroundColor: colors.surfaceMuted }]}>
      {missing ? (
        <AppText variant="caption" tone="muted" style={styles.text} testID="meal-photo-missing">
          {online ? t.food.photos.missing : t.food.photos.offline}
        </AppText>
      ) : (
        <Image
          source={{ uri: photo.url ?? undefined, cacheKey: photo.id }}
          recyclingKey={photo.id}
          cachePolicy="disk"
          contentFit={fit}
          style={styles.image}
          // Its button or its screen names it.
          accessible={false}
          onError={() => {
            setFailedUrl(photo.url);
            if (online) onExpired?.();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  text: { textAlign: 'center', padding: tokens.space.xs },
});
