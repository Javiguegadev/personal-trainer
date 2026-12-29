import { tokens } from '@pt/ui';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';

type Area = keyof (typeof tokens.area)['light'];

/** A card of the Salud tab (spec 041): its surface, around one or more parts to press. */
export function LinkCard({
  children,
  fill = false,
  testID,
}: {
  children: ReactNode;
  /** As tall as the card beside it. */
  fill?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.card, fill && styles.grow, { backgroundColor: colors.surface }]}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** A part of the card that opens a screen: its title, and what a screen reader says of all of it. */
export function LinkCardPart({
  title,
  area,
  a11y,
  hint,
  onPress,
  children,
  testID,
}: {
  title: string;
  area?: Area;
  a11y: string;
  hint?: string;
  onPress: () => void;
  children: ReactNode;
  testID: string;
}) {
  const { scheme } = useTheme();
  return (
    <Pressable
      role="button"
      accessibilityLabel={a11y}
      accessibilityHint={hint}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.part, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.title}>
        {area ? (
          <View style={[styles.dot, { backgroundColor: tokens.area[scheme][area] }]} />
        ) : null}
        <AppText variant="label" tone="muted" style={styles.grow}>
          {title}
        </AppText>
        <AppText tone="muted">›</AppText>
      </View>
      {children}
    </Pressable>
  );
}

/** The room of a card while its data load, so nothing jumps. */
export function CardSkeleton({ height, testID }: { height: number; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.skeleton, { height, backgroundColor: colors.surface }]}
      aria-hidden
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: tokens.radius.lg, padding: tokens.space.md, gap: tokens.space.md },
  part: { gap: tokens.space.xs, minHeight: tokens.layout.minTouchTarget },
  title: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  grow: { flex: 1 },
  skeleton: { borderRadius: tokens.radius.lg },
});
