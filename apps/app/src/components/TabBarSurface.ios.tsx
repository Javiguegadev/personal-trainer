import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, View, type ViewProps } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

const HAS_GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** Glass from iOS 26, opaque before it and with "Reduce Transparency" on (spec 037 AC7). */
export function TabBarSurface({ style, ...rest }: ViewProps) {
  const { colors, scheme } = useTheme();
  const [opaque, setOpaque] = useState(false);
  useEffect(() => {
    if (!HAS_GLASS) return;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then(setOpaque)
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOpaque);
    return () => subscription.remove();
  }, []);
  if (HAS_GLASS && !opaque) return <GlassView colorScheme={scheme} style={style} {...rest} />;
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
