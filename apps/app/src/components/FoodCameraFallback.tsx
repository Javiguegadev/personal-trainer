import type { ImageUpload } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { pickPhoto } from '@/lib/photo';
import { AppText } from './AppText';
import { BarcodeField } from './BarcodeField';
import { Button } from './Button';
import { Notice } from './Notice';
import { RoundButton } from './RoundButton';
import { Screen } from './Screen';
import { SegmentedControl } from './SegmentedControl';

/** What the camera reads: the plate (spec 007), a barcode or a nutrition label (spec 006). */
export type CameraMode = 'meal' | 'code' | 'label';

export interface FoodCameraProps {
  mode: CameraMode;
  onMode: (mode: CameraMode) => void;
  /** The modes offered: a recipe's picker has no plate (AC8). */
  modes: readonly CameraMode[];
  online: boolean;
  /** A barcode lookup is running: reads are ignored until it ends. */
  busy: boolean;
  /** About the barcode lookup: "looking for the product", or that it needs a connection. */
  notice?: ReactNode;
  /** A valid barcode, read or typed, in its canonical form (spec 006 AC2). */
  onCode: (barcode: string) => void;
  onPhoto: (mode: 'meal' | 'label', image: ImageUpload) => void;
  onSearch: () => void;
  /** Null where a sentence is not offered (a recipe's picker). */
  onDescribe: (() => void) | null;
  onClose: () => void;
}

/** Picks a photo with the system's screens; says so when it cannot be used. */
export function usePhotoPick(onPhoto: FoodCameraProps['onPhoto']) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Runs one capture at a time, whatever takes the photo. */
  const run = async (mode: 'meal' | 'label', take: () => Promise<ImageUpload | null>) => {
    setError(null);
    setPicking(true);
    try {
      const image = await take();
      if (image) onPhoto(mode, image);
    } catch {
      setError(t.food.camera.failed);
    } finally {
      setPicking(false);
    }
  };
  /** Call it straight from a press: a browser only opens its picker during a user gesture. */
  const pick = (mode: 'meal' | 'label', source: 'camera' | 'library') =>
    run(mode, async () => {
      const photo = await pickPhoto(source);
      if (photo.status === 'denied') setError(t.food.camera.deniedText);
      return photo.status === 'ok' ? photo.image : null;
    });
  return { picking, error, run, pick, clear: () => setError(null) };
}

/**
 * The camera's choices without a live camera (spec 038 AC6, AC9): in a browser, and on a phone without
 * the permission or whose camera failed (`problem`). The gallery, the typed code, the search and the
 * sentence always work.
 */
export function FoodCameraFallback({
  mode,
  onMode,
  modes,
  online,
  busy,
  notice,
  onCode,
  onPhoto,
  onSearch,
  onDescribe,
  onClose,
  systemCamera,
  problem,
}: FoodCameraProps & {
  /** The browser's own capture, beside the gallery. */
  systemCamera: boolean;
  problem?: ReactNode;
}) {
  const { t } = useI18n();
  const c = t.food.camera;
  const { picking, error, pick, clear } = usePhotoPick(onPhoto);
  return (
    <Screen
      testID="food-camera"
      footer={
        <View style={styles.row}>
          <View style={styles.grow}>
            <Button
              variant="secondary"
              label={c.search}
              onPress={onSearch}
              testID="food-camera-search"
            />
          </View>
          {onDescribe ? (
            <View style={styles.grow}>
              <Button
                variant="secondary"
                label={c.describe}
                onPress={onDescribe}
                testID="food-camera-describe"
              />
            </View>
          ) : null}
        </View>
      }
    >
      <View style={styles.row}>
        <View style={styles.grow}>
          <AppText variant="title" accessibilityRole="header">
            {c.title}
          </AppText>
        </View>
        <RoundButton icon="close" label={c.close} onPress={onClose} testID="food-camera-close" />
      </View>
      <SegmentedControl
        label={c.mode}
        options={modes.map((value) => ({ value, label: c.modes[value] }))}
        value={mode}
        onChange={(next) => {
          clear();
          onMode(next);
        }}
        testID="food-camera-mode"
      />
      {problem}
      <AppText tone="muted">{mode === 'code' ? c.typeHelp : c.help[mode]}</AppText>
      {mode === 'code' ? (
        <>
          {notice}
          <BarcodeField busy={busy} onCode={onCode} />
        </>
      ) : (
        <>
          {online ? null : (
            <Notice tone="info" message={c.offline[mode]} testID="food-camera-offline" />
          )}
          {error ? <Notice tone="warning" message={error} testID="food-camera-error" /> : null}
          {systemCamera ? (
            <Button
              label={c.shutter}
              onPress={() => void pick(mode, 'camera')}
              disabled={picking || !online}
              testID="food-camera-take"
            />
          ) : null}
          <Button
            variant={systemCamera ? 'secondary' : 'primary'}
            label={c.gallery}
            onPress={() => void pick(mode, 'library')}
            disabled={picking || !online}
            testID="food-camera-gallery"
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  grow: { flex: 1 },
});
