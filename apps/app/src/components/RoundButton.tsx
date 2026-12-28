import { tokens } from '@pt/ui';
import { Pressable, StyleSheet } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { Icon, type IconName } from './Icon';

/** A round button with an icon only, named for screen readers ("Perfil", "Cerrar"). */
export function RoundButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: colors.surfaceMuted, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Icon name={icon} color={colors.text} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: tokens.layout.minTouchTarget,
    height: tokens.layout.minTouchTarget,
    borderRadius: tokens.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
