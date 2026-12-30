import {
  photosOfMeal,
  type MealPhotoUploadState,
  type UploadMealPhotoVariables,
} from '@pt/api-client';
import {
  MEAL_PHOTO_LIMITS,
  type MealPhoto,
  type MealPhotosQuery,
  type MealType,
} from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useMealPhotoName } from '@/hooks/useMealPhotoName';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import {
  useMealPhotos,
  useMealPhotoSettings,
  useMealPhotoUploads,
  useMealPhotoWrites,
} from '@/lib/api';
import { newId } from '@/lib/id';
import { pickMealPhoto } from '@/lib/photo';
import { AppText } from './AppText';
import { Button } from './Button';
import { MealPhotoImage } from './MealPhotoImage';
import { MealPhotoViewer } from './MealPhotoViewer';
import { Notice } from './Notice';

/**
 * The photos of a meal with foods (spec 043 AC3, AC4, AC6): small pictures, the ones on their way, and
 * "Añadir foto", which never goes to the AI. The screen leaves it out where photos are not allowed (AC12).
 */
export function MealPhotos({
  range,
  localDate,
  mealType,
  canAdd,
}: {
  /** The days the screen loads together. */
  range: MealPhotosQuery;
  localDate: string;
  mealType: MealType;
  canAdd: boolean;
}) {
  const { t } = useI18n();
  const { nameOf, addTo } = useMealPhotoName();
  const photos = useMealPhotos(range);
  const { uploads, dismiss } = useMealPhotoUploads();
  const { upload } = useMealPhotoWrites();
  const [openId, setOpenId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const p = t.food.photos;

  const kept = photosOfMeal(photos.data?.photos ?? [], localDate, mealType);
  const mine = uploads.filter((u) => u.localDate === localDate && u.mealType === mealType);
  const sending = mine.filter((u) => u.status === 'pending');
  const failed = mine.filter((u) => u.status === 'error');
  const open = kept.find((photo) => photo.id === openId);
  const full = kept.length + sending.length >= MEAL_PHOTO_LIMITS.perMeal;

  const send = (variables: UploadMealPhotoVariables) => {
    dismiss(variables.id);
    upload.mutate(variables);
  };

  return (
    <View style={styles.wrap} testID={`meal-${mealType}-photos`}>
      {kept.length + sending.length > 0 ? (
        <View style={styles.strip}>
          {kept.map((photo, index) => (
            <Thumbnail
              key={photo.id}
              photo={photo}
              label={nameOf(photo, index, kept.length)}
              onPress={() => setOpenId(photo.id)}
              onExpired={() => void photos.refetch()}
            />
          ))}
          {sending.map((u) => (
            <SendingFrame key={u.id} />
          ))}
        </View>
      ) : null}
      {failed.map((u) => (
        <FailedUpload
          key={u.id}
          upload={u}
          onRetry={() => send(u.variables)}
          onDismiss={() => dismiss(u.id)}
        />
      ))}
      {photos.isError && !photos.data ? (
        <View style={styles.row} testID="meal-photos-error">
          <AppText variant="caption" tone="muted" style={styles.grow}>
            {p.loadError}
          </AppText>
          <Button variant="ghost" label={t.common.retry} onPress={() => void photos.refetch()} />
        </View>
      ) : null}
      {canAdd && !full ? (
        choosing ? (
          <AddPhoto
            onPhoto={(image) => {
              setChoosing(false);
              send({ id: newId(), localDate, mealType, image });
            }}
            onCancel={() => setChoosing(false)}
          />
        ) : (
          <View style={styles.start}>
            <Button
              variant="ghost"
              label={p.add}
              accessibilityLabel={addTo(mealType)}
              onPress={() => setChoosing(true)}
              testID={`meal-${mealType}-add-photo`}
            />
          </View>
        )
      ) : null}
      {open ? <MealPhotoViewer photo={open} onClose={() => setOpenId(null)} /> : null}
    </View>
  );
}

function Thumbnail({
  photo,
  label,
  onPress,
  onExpired,
}: {
  photo: MealPhoto;
  label: string;
  onPress: () => void;
  onExpired: () => void;
}) {
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID="meal-photo"
      style={({ pressed }) => [styles.thumbnail, { opacity: pressed ? 0.7 : 1 }]}
    >
      <MealPhotoImage photo={photo} fit="cover" onExpired={onExpired} />
    </Pressable>
  );
}

function SendingFrame() {
  const { t } = useI18n();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.thumbnail, styles.centre, { backgroundColor: colors.surfaceMuted }]}
      testID="meal-photo-sending"
    >
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.food.photos.sending} />
    </View>
  );
}

/** The meal is saved; only the photo is not (AC3). A refusal says why and cannot be sent again. */
function FailedUpload({
  upload,
  onRetry,
  onDismiss,
}: {
  upload: MealPhotoUploadState;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const online = useOnline();
  const errors: Record<string, string> = t.errors;
  const p = t.food.photos;
  return (
    <Notice
      tone="warning"
      message={upload.refusal ? `${p.failed}. ${errors[upload.refusal] ?? ''}`.trim() : p.failed}
      testID="meal-photo-failed"
    >
      <View style={styles.row}>
        {upload.refusal ? null : (
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={onRetry}
            disabled={!online}
            testID="meal-photo-retry"
          />
        )}
        <Button variant="ghost" label={p.discard} onPress={onDismiss} testID="meal-photo-discard" />
      </View>
    </Notice>
  );
}

/** Camera or gallery. Until the first photo is kept, one line says where it stays (AC4). */
function AddPhoto({
  onPhoto,
  onCancel,
}: {
  onPhoto: (image: UploadMealPhotoVariables['image']) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const online = useOnline();
  const settings = useMealPhotoSettings();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = t.food.camera;
  const p = t.food.photos;

  /** Straight from the press: a browser only opens its picker during a user gesture. */
  const pick = async (source: 'camera' | 'library') => {
    setError(null);
    setBusy(true);
    try {
      const photo = await pickMealPhoto(source);
      if (photo.status === 'ok') return onPhoto(photo.image);
      if (photo.status === 'denied') setError(p.denied);
    } catch {
      setError(p.unusable);
    }
    setBusy(false);
  };

  return (
    <View style={styles.wrap} testID="meal-photo-choose">
      {settings.data?.count === 0 ? (
        <AppText variant="caption" tone="muted" testID="meal-photo-first">
          {p.first}
        </AppText>
      ) : null}
      {online ? null : (
        <AppText variant="caption" tone="muted" testID="meal-photo-offline">
          {p.needsConnection}
        </AppText>
      )}
      {error ? <Notice tone="warning" message={error} /> : null}
      <View style={styles.row}>
        <Button
          variant="secondary"
          label={c.shutter}
          onPress={() => void pick('camera')}
          disabled={busy || !online}
          testID="meal-photo-camera"
        />
        <Button
          variant="secondary"
          label={c.gallery}
          onPress={() => void pick('library')}
          disabled={busy || !online}
          testID="meal-photo-gallery"
        />
        <Button variant="ghost" label={t.food.portion.cancel} onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: tokens.space.sm, paddingTop: tokens.space.sm },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.space.sm },
  start: { alignSelf: 'flex-start', marginLeft: -tokens.space.lg },
  grow: { flex: 1 },
  thumbnail: { width: 72, height: 72, borderRadius: tokens.radius.md, overflow: 'hidden' },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
