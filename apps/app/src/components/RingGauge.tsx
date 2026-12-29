import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';

const STROKE = 12;

/** A ring filled from the top by `progress` (0 to 1); what it means is the text inside it. */
export function RingGauge({
  progress,
  size = 140,
  children,
}: {
  progress: number;
  size?: number;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const radius = (size - STROKE) / 2;
  const length = 2 * Math.PI * radius;
  const filled = Math.min(1, Math.max(0, progress)) * length;
  return (
    <View style={[styles.ring, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} aria-hidden>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.surfaceMuted}
          strokeWidth={STROKE}
          fill="none"
        />
        {filled > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={colors.primary}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[filled, length]}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            fill="none"
          />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { padding: 18, alignItems: 'center', justifyContent: 'center' },
});
