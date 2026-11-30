import { tokens } from '@pt/ui';
import { Linking, StyleSheet, View } from 'react-native';
import type { Dictation, DictationNotice as Notice_ } from '@/hooks/useDictation';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { Button } from './Button';
import { Notice } from './Notice';

/** Whether the field shows the microphone and its hint (spec 016 AC1). */
export const showsDictation = (dictation: Dictation) =>
  dictation.availability === 'available' || dictation.availability === 'needs_download';

/**
 * "Dictar" / "Parar" (spec 016 AC1, AC3): hidden where recognition cannot stay on the phone. While
 * listening, three bars follow the voice.
 */
export function DictateButton({ dictation }: { dictation: Dictation }) {
  const { t } = useI18n();
  const v = t.voice;
  if (!showsDictation(dictation)) return null;
  return (
    <Button
      variant={dictation.listening ? 'primary' : 'secondary'}
      label={dictation.listening ? v.stop : v.dictate}
      accessibilityLabel={dictation.listening ? v.stopA11y : v.dictateA11y}
      icon={<Level level={dictation.listening ? dictation.level : null} />}
      onPress={dictation.toggle}
      disabled={dictation.disabled}
      testID={dictation.listening ? 'dictate-stop' : 'dictate'}
    />
  );
}

/** A microphone mark at rest, the voice level while listening. */
function Level({ level }: { level: number | null }) {
  const { colors } = useTheme();
  const color = level === null ? colors.text : colors.onPrimary;
  const voice = level === null ? null : Math.min(1, Math.max(0, level));
  const heights = voice === null ? [6, 12, 6] : [0.6, 1, 0.6].map((k) => 4 + 12 * k * voice);
  return (
    <View
      style={styles.level}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {heights.map((height, i) => (
        <View key={i} style={[styles.bar, { height, backgroundColor: color }]} />
      ))}
    </View>
  );
}

const NOTICE_TEXT = {
  denied: 'permissionDenied',
  download_needed: 'downloadNeeded',
  download_started: 'downloadStarted',
  limit: 'limitReached',
  no_speech: 'noSpeech',
  mic_failed: 'failed',
  language_unavailable: 'languageUnavailable',
} as const satisfies Record<Notice_, string>;

/** The hint under a field with the microphone, and what happened while listening (AC2, AC4, AC5, AC7). */
export function DictationNotice({ dictation }: { dictation: Dictation }) {
  const { t } = useI18n();
  const v = t.voice;
  const { notice, listening } = dictation;
  if (listening || !notice) return null;
  const tone = notice === 'download_started' ? 'info' : 'warning';
  return (
    <Notice tone={tone} message={v[NOTICE_TEXT[notice]]} testID={`dictate-notice-${notice}`}>
      {notice === 'denied' ? (
        <View style={styles.action}>
          <Button
            variant="secondary"
            label={v.openSettings}
            onPress={() => void Linking.openSettings()}
            testID="dictate-open-settings"
          />
        </View>
      ) : notice === 'download_needed' ? (
        <View style={styles.action}>
          <Button
            variant="secondary"
            label={v.download}
            onPress={dictation.download}
            testID="dictate-download"
          />
        </View>
      ) : null}
    </Notice>
  );
}

/**
 * The field's hint: "Escuchando…" while listening, the dictation one where the microphone shows, the
 * keyboard one elsewhere (AC1).
 */
export function useDictationHint(dictation: Dictation, keyboardHint: string): string {
  const { t } = useI18n();
  if (dictation.listening) return t.voice.listening;
  return showsDictation(dictation) ? t.voice.hint : keyboardHint;
}

const styles = StyleSheet.create({
  level: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 16 },
  bar: { width: 3, borderRadius: tokens.radius.full },
  action: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
