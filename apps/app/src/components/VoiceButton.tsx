import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, type ColorValue } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useI18n } from '@/hooks/useI18n';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useTheme } from '@/hooks/useTheme';

/** The button's size (spec 021 AC1); the tab screens keep this much room under their last row. */
export const VOICE_BUTTON_SIZE = 56;

/**
 * The round microphone button of the tab screens (spec 021 AC1): it opens the command sheet, which
 * starts listening at once where the phone recognizes on the device, or shows the field elsewhere
 * (AC2). Hidden while the keyboard is open; the stacked screens cover it.
 */
export function VoiceButton() {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const keyboard = useKeyboardVisible();
  if (keyboard) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.voice.command.button}
      onPress={() => router.push('/voice')}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.primary, shadowColor: colors.text },
        pressed && styles.pressed,
      ]}
      hitSlop={tokens.space.xs}
      testID="voice-button"
    >
      <MicrophoneIcon color={colors.onPrimary} />
    </Pressable>
  );
}

export function MicrophoneIcon({ color, size = 26 }: { color: ColorValue; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={9} y={3} width={6} height={11} rx={3} fill={color} />
      <Path
        d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  button: {
    width: VOICE_BUTTON_SIZE,
    height: VOICE_BUTTON_SIZE,
    borderRadius: tokens.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  pressed: { opacity: 0.85 },
});
