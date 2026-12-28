import type { ViewProps } from 'react-native';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

/** The ground of the floating tab bar: opaque on Android and the web (spec 037 AC7). */
export function TabBarSurface({ style, ...rest }: ViewProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        style,
        { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
      ]}
      {...rest}
    />
  );
}
