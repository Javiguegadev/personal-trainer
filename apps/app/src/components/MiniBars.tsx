import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

/**
 * A few days as small bars, the last one today (spec 039). Null is a day without data: a dotted line, not
 * a zero. Hidden from screen readers: the tile around it says the figure in words.
 */
export function MiniBars({
  values,
  color,
  height = 40,
}: {
  values: readonly (number | null)[];
  color: string;
  height?: number;
}) {
  const { colors } = useTheme();
  const top = Math.max(1, ...values.map((value) => value ?? 0));
  return (
    <View style={[styles.plot, { height }]} aria-hidden>
      {values.map((value, index) => (
        <View
          // The position is the day.
          key={index}
          style={
            value
              ? [
                  styles.bar,
                  { backgroundColor: color, height: Math.max(4, (value / top) * height) },
                  index < values.length - 1 && styles.past,
                ]
              : [styles.empty, { borderColor: colors.textMuted }]
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  bar: { flex: 1, maxWidth: 16, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  past: { opacity: 0.55 },
  empty: { flex: 1, maxWidth: 16, borderTopWidth: 2, borderStyle: 'dotted' },
});
