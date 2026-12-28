import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';

const SIZE = 140;
const STROKE = 12;
const RADIUS = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * RADIUS;

/** A ring filled from the top by `progress` (0 to 1); what it means is the text inside it. */
export function RingGauge({ progress, children }: { progress: number; children: ReactNode }) {
  const { colors } = useTheme();
  const filled = Math.min(1, Math.max(0, progress)) * LENGTH;
  return (
    <View style={styles.ring}>
      <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill} aria-hidden>
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke={colors.surfaceMuted}
          strokeWidth={STROKE}
          fill="none"
        />
        {filled > 0 ? (
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={colors.primary}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[filled, LENGTH]}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
            fill="none"
          />
        ) : null}
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { width: SIZE, height: SIZE, padding: 18, alignItems: 'center', justifyContent: 'center' },
});
