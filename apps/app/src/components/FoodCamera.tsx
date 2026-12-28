import { normalizeBarcode, type BarcodeType } from '@pt/core';
import { tokens } from '@pt/ui';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/hooks/useAccessibilityPrefs';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { preparePhoto } from '@/lib/photo';
import { AppText } from './AppText';
import { Button } from './Button';
import {
  FoodCameraFallback,
  usePhotoPick,
  type CameraMode,
  type FoodCameraProps,
} from './FoodCameraFallback';
import { Icon, type IconName } from './Icon';
import { Notice } from './Notice';
import { RoundButton } from './RoundButton';
import { Screen } from './Screen';
import { SegmentedControl } from './SegmentedControl';

const BARCODE_TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];

/** The same code is not reported again while the camera keeps seeing it. */
const SAME_CODE_MS = 3000;

/** False while the app is in the background: the camera and the torch stop. */
function useForeground(): boolean {
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setForeground(state !== 'background'),
    );
    return () => subscription.remove();
  }, []);
  return foreground;
}

/**
 * The one camera of the food log (spec 038 AC1–AC7): the plate, a barcode or a label. The permission is
 * explained before the system asks for it; without it, or with a camera error, the same choices show
 * without the live camera.
 */
export function FoodCamera(props: FoodCameraProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const c = t.food.camera;
  const [permission, requestPermission] = useCameraPermissions();
  const [failed, setFailed] = useState(false);
  const [typing, setTyping] = useState(false);

  if (!permission) {
    return (
      <Screen testID="food-camera">
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      </Screen>
    );
  }
  if (!permission.granted) {
    return (
      <FoodCameraFallback
        {...props}
        systemCamera={false}
        problem={
          <Notice
            tone="info"
            title={c.permissionTitle}
            message={permission.canAskAgain ? c.permissionText : c.deniedText}
          >
            {permission.canAskAgain ? (
              <Button
                label={c.allow}
                onPress={() => void requestPermission()}
                testID="food-camera-allow"
              />
            ) : (
              <Button
                variant="secondary"
                label={c.openSettings}
                onPress={() => void Linking.openSettings()}
                testID="food-camera-settings"
              />
            )}
          </Notice>
        }
      />
    );
  }
  if (failed || (typing && props.mode === 'code')) {
    return (
      <FoodCameraFallback
        {...props}
        onClose={failed ? props.onClose : () => setTyping(false)}
        onMode={(mode) => {
          setTyping(false);
          props.onMode(mode);
        }}
        systemCamera={false}
        problem={failed ? <Notice tone="warning" message={c.error} /> : undefined}
      />
    );
  }
  return (
    <LiveCamera {...props} onFailed={() => setFailed(true)} onTypeCode={() => setTyping(true)} />
  );
}

function LiveCamera({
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
  onFailed,
  onTypeCode,
}: FoodCameraProps & { onFailed: () => void; onTypeCode: () => void }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const foreground = useForeground();
  const c = t.food.camera;
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const last = useRef<{ barcode: string; at: number } | null>(null);
  const { picking, error, run, pick, clear } = usePhotoPick(onPhoto);

  // Coming back from the background mounts the camera again, with the torch off.
  const [wasForeground, setWasForeground] = useState(foreground);
  if (wasForeground !== foreground) {
    setWasForeground(foreground);
    setReady(false);
    setTorch(false);
  }

  const onScanned = ({ type, data }: BarcodeScanningResult) => {
    // The symbology decides how eight digits are read (EAN-8 or UPC-E); an unknown name is ignored.
    const symbology = BARCODE_TYPES.find((known) => known === type);
    const barcode = normalizeBarcode(data, symbology);
    // A wrong check digit is a bad read: keep scanning.
    if (barcode === null) return;
    const now = Date.now();
    if (last.current?.barcode === barcode && now - last.current.at < SAME_CODE_MS) return;
    last.current = { barcode, at: now };
    onCode(barcode);
  };

  const takePhoto = (photoMode: Exclude<CameraMode, 'code'>) =>
    run(photoMode, async () => {
      const photo = await camera.current?.takePictureAsync({ quality: 1 });
      if (!photo) throw new Error('the camera gave no photo');
      return preparePhoto(photo);
    });

  const message =
    mode === 'code' ? (
      notice
    ) : error ? (
      <Notice tone="warning" message={error} testID="food-camera-error" />
    ) : online ? null : (
      <Notice tone="info" message={c.offline[mode]} testID="food-camera-offline" />
    );

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.fill, { backgroundColor: colors.background }]}
      testID="food-camera"
    >
      <View style={[styles.view, { backgroundColor: colors.surfaceMuted }]}>
        {foreground ? (
          <CameraView
            ref={camera}
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            animateShutter={!reduceMotion}
            barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
            onBarcodeScanned={mode === 'code' && !busy ? onScanned : undefined}
            onCameraReady={() => setReady(true)}
            onMountError={onFailed}
          />
        ) : null}
        <View
          style={[
            styles.frame,
            mode === 'code' ? styles.codeFrame : styles.photoFrame,
            { borderColor: colors.onPrimary },
          ]}
          pointerEvents="none"
        />
        <SafeAreaView edges={['top']} style={styles.top}>
          <RoundButton icon="close" label={c.close} onPress={onClose} testID="food-camera-close" />
          <RoundButton
            icon="torch"
            label={torch ? c.torchOff : c.torchOn}
            onPress={() => setTorch(!torch)}
            testID="food-camera-torch"
          />
        </SafeAreaView>
      </View>
      <View style={styles.panel}>
        {message}
        <AppText tone="muted" style={styles.help}>
          {c.help[mode]}
        </AppText>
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
        {mode === 'code' ? (
          <Button
            variant="secondary"
            label={c.typeCode}
            onPress={onTypeCode}
            testID="food-camera-type"
          />
        ) : (
          <View style={styles.actions}>
            <CameraAction
              icon="image"
              label={c.gallery}
              disabled={picking || !online}
              onPress={() => void pick(mode, 'library')}
              testID="food-camera-gallery"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={c.shutter}
              aria-disabled={!ready || picking || !online}
              disabled={!ready || picking || !online}
              onPress={() => void takePhoto(mode)}
              testID="food-camera-take"
              style={({ pressed }) => [
                styles.shutter,
                {
                  borderColor: colors.primary,
                  opacity: !ready || picking || !online ? 0.4 : pressed ? 0.7 : 1,
                },
              ]}
            >
              {picking ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <View style={[styles.shutterCore, { backgroundColor: colors.primary }]} />
              )}
            </Pressable>
            {/* Keeps the shutter in the middle. */}
            <View style={styles.action} />
          </View>
        )}
        <View style={styles.links}>
          <CameraAction
            icon="search"
            label={c.search}
            onPress={onSearch}
            testID="food-camera-search"
          />
          {onDescribe ? (
            <CameraAction
              icon="pencil"
              label={c.describe}
              onPress={onDescribe}
              testID="food-camera-describe"
            />
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

function CameraAction({
  icon,
  label,
  onPress,
  disabled = false,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.action, { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Icon name={icon} color={colors.text} size={22} />
      <AppText variant="caption" maxFontSizeMultiplier={1.5}>
        {label}
      </AppText>
    </Pressable>
  );
}

const SHUTTER = 72;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  view: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    padding: tokens.space.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  // The frame tells where to hold the plate or the product, not what is read.
  frame: { borderWidth: 3, borderRadius: tokens.radius.lg },
  photoFrame: { width: '82%', aspectRatio: 1, maxHeight: '75%' },
  codeFrame: { width: '80%', height: 120 },
  panel: {
    width: '100%',
    maxWidth: tokens.layout.maxContentWidth,
    alignSelf: 'center',
    padding: tokens.space.md,
    gap: tokens.space.md,
  },
  help: { textAlign: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  links: { flexDirection: 'row', justifyContent: 'space-around' },
  action: {
    minWidth: 88,
    minHeight: tokens.layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  shutter: {
    width: SHUTTER,
    height: SHUTTER,
    borderRadius: tokens.radius.full,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterCore: { width: SHUTTER - 18, height: SHUTTER - 18, borderRadius: tokens.radius.full },
});
