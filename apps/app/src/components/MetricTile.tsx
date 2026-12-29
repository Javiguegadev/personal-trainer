import { tokens } from '@pt/ui';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

type Area = keyof (typeof tokens.area)['light'];

interface MetricTileProps {
  title: string;
  /** The colour beside the title; none for a tile of no area (the weight). */
  area?: Area;
  /** The one figure or word of the tile. */
  figure: string;
  figureTestID?: string;
  detail?: ReactNode;
  /** One small graphic. */
  graphic?: ReactNode;
  /** The whole tile in one sentence (AC4). */
  a11y: string;
  hint?: string;
  onPress: () => void;
  /** Under the pressable part: a quick button, a question. */
  children?: ReactNode;
  /** The graphic beside the figure, for a tile of the full width. */
  wide?: boolean;
  testID: string;
  pressTestID?: string;
}

/** A panel tile (spec 039): a title, one figure, its state in words and one graphic. A tap opens more. */
export function MetricTile({
  title,
  area,
  figure,
  figureTestID,
  detail,
  graphic,
  a11y,
  hint,
  onPress,
  children,
  wide = false,
  testID,
  pressTestID,
}: MetricTileProps) {
  const { colors, scheme } = useTheme();
  const stacked = useStacked();
  // Only side by side do two tiles share the width; in a column a basis of 0 would be a height of 0.
  const half = !wide && !stacked;
  return (
    <View
      style={[styles.tile, half && styles.half, { backgroundColor: colors.surface }]}
      testID={testID}
    >
      <Pressable
        role="button"
        accessibilityLabel={a11y}
        accessibilityHint={hint}
        onPress={onPress}
        testID={pressTestID}
        style={({ pressed }) => [styles.press, wide && styles.wide, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View style={[styles.text, wide && styles.grow]}>
          <View style={styles.title}>
            {area ? (
              <View style={[styles.dot, { backgroundColor: tokens.area[scheme][area] }]} />
            ) : null}
            <AppText variant="label" tone="muted">
              {title}
            </AppText>
          </View>
          <AppText variant="figure" weight="bold" testID={figureTestID}>
            {figure}
          </AppText>
          {detail}
        </View>
        {graphic ? <View style={wide ? styles.side : null}>{graphic}</View> : null}
      </Pressable>
      {children}
    </View>
  );
}

/** Without data a tile is one line that says how to fill it (AC3). */
export function EmptyTile({
  title,
  area,
  text,
  onPress,
  testID,
}: {
  title: string;
  /** None for the weight, as in `MetricTile`. */
  area?: Area;
  text: string;
  onPress: () => void;
  testID: string;
}) {
  const { colors, scheme } = useTheme();
  return (
    <Pressable
      role="button"
      accessibilityLabel={`${title}. ${text}`}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.empty,
        { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {area ? <View style={[styles.dot, { backgroundColor: tokens.area[scheme][area] }]} /> : null}
      <AppText variant="label" weight="regular" style={styles.grow}>
        <AppText variant="label">{title}</AppText>
        {` · ${text}`}
      </AppText>
      <AppText tone="muted">›</AppText>
    </Pressable>
  );
}

/** With large text the tiles of a row go one under the other (AC2). */
export const useStacked = () => useWindowDimensions().fontScale >= 1.3;

/** Two tiles side by side; one under the other with large text (AC2). */
export function TileRow({ children }: { children: ReactNode }) {
  return <View style={useStacked() ? styles.column : styles.row}>{children}</View>;
}

/** "Título: cifra. Estado." for a tile's sentence, without the empty parts. */
export function useTileSentence() {
  const { format, t } = useI18n();
  return (title: string, figure: string, ...details: (string | null | undefined)[]) =>
    [format(t.today.tiles.sentence, { title, figure }), ...details].filter(Boolean).join(' ');
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: tokens.space.sm },
  column: { gap: tokens.space.sm },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  tile: {
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.sm,
  },
  press: { flexGrow: 1, gap: tokens.space.sm, justifyContent: 'space-between' },
  wide: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md },
  text: { gap: 2 },
  grow: { flex: 1 },
  side: { width: 104 },
  title: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  empty: {
    minHeight: tokens.layout.minTouchTarget,
    borderRadius: tokens.radius.lg,
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
  },
});
