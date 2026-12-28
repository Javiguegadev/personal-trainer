import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { fontStyle } from '@/lib/fonts';
import { AppText } from './AppText';

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testID?: string;
}

export function Checkbox({ label, checked, onChange, disabled = false, testID }: CheckboxProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      // `aria-checked`, not `accessibilityState`: react-native-web only renders the former, so a screen
      // reader on the web knows whether it is ticked.
      role="checkbox"
      accessibilityLabel={label}
      aria-checked={checked}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      testID={testID}
      style={[styles.row, disabled && styles.disabled]}
    >
      <View
        style={[
          styles.box,
          {
            borderColor: checked ? colors.primary : colors.textMuted,
            backgroundColor: checked ? colors.primary : colors.surface,
          },
        ]}
      >
        {checked ? (
          <Text style={[styles.tick, fontStyle('bold'), { color: colors.onPrimary }]}>✓</Text>
        ) : null}
      </View>
      <AppText style={styles.label}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: tokens.space.md,
    minHeight: tokens.layout.minTouchTarget,
    paddingVertical: tokens.space.sm,
  },
  box: {
    width: 26,
    height: 26,
    borderRadius: tokens.radius.sm,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  tick: { fontSize: 16, lineHeight: 18 },
  label: { flex: 1 },
  disabled: { opacity: 0.5 },
});
