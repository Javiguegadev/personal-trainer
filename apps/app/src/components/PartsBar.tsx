import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

export interface BarPart {
  key: string;
  label: string;
  /** What the row says at its right: "1 h 20 min". */
  value: string;
  amount: number;
  /** How strong the colour is, 0 to 1; null for a neutral part. */
  strength: number | null;
}

/**
 * Parts of a whole as one segmented bar, and a row per part with its colour, its word and its value (spec
 * 040 AC15, AC16). The bar is decorative: every row is text.
 */
export function PartsBar({
  parts,
  color,
  testID,
}: {
  parts: readonly BarPart[];
  color: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  const paint = (part: BarPart) =>
    part.strength === null
      ? { backgroundColor: colors.textMuted }
      : { backgroundColor: color, opacity: part.strength };
  return (
    <View style={styles.block} testID={testID}>
      <View style={styles.bar} aria-hidden>
        {parts
          .filter((part) => part.amount > 0)
          .map((part) => (
            <View key={part.key} style={[styles.part, { flexGrow: part.amount }, paint(part)]} />
          ))}
      </View>
      {parts.map((part) => (
        <View
          key={part.key}
          accessible
          accessibilityLabel={`${part.label}: ${part.value}`}
          style={styles.row}
          testID={testID ? `${testID}-${part.key}` : undefined}
        >
          <View style={styles.word}>
            <View style={[styles.dot, paint(part)]} />
            <AppText>{part.label}</AppText>
          </View>
          <AppText tone="muted">{part.value}</AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: tokens.space.xs },
  bar: {
    flexDirection: 'row',
    gap: 2,
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    marginBottom: tokens.space.xs,
  },
  part: { flexBasis: 0, minWidth: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space.sm },
  word: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, flexShrink: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
