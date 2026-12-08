import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { setAssistantThinking, useAssistantThinking } from '@/lib/assistantPrefs';
import { AppText } from './AppText';

const TRACK_W = 44;
const TRACK_H = 26;
const THUMB = 20;

/**
 * "Razonar antes de responder" (spec 019 AC14): only for an account on `ASSISTANT_LAB_EMAILS`, to
 * compare the evaluated mode with the faster one. On by default, remembered on the device. The whole
 * row is the switch, so the touch target is the row; the thumb's side shows the state, not only the
 * colour.
 */
export function ThinkingSwitch() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const labs = t.assistant.labs;
  const on = useAssistantThinking() === 'adaptive';
  return (
    <Pressable
      role="switch"
      aria-checked={on}
      accessibilityLabel={labs.thinking}
      accessibilityHint={labs.thinkingHint}
      onPress={() => setAssistantThinking(on ? 'off' : 'adaptive')}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}
      testID="ask-thinking-switch"
    >
      <View style={styles.texts}>
        <AppText>{labs.thinking}</AppText>
        <AppText variant="caption" tone="muted">
          {labs.thinkingHint}
        </AppText>
      </View>
      <View
        style={[
          styles.track,
          {
            backgroundColor: on ? colors.primary : colors.surfaceMuted,
            borderColor: on ? colors.primary : colors.border,
            alignItems: on ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        <View
          style={[styles.thumb, { backgroundColor: on ? colors.onPrimary : colors.textMuted }]}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    minHeight: tokens.layout.minTouchTarget,
  },
  texts: { flex: 1, gap: 2 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: TRACK_H / 2,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2 },
});
