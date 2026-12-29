import type { Units, WaterTarget } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import type { WaterDayView } from '@/hooks/useWater';
import { useWaterFormat } from '@/hooks/useWaterFormat';
import { AppText } from './AppText';

/**
 * What was drunk over the target ("1,2 de 2,4 L"), the bar, "Objetivo cumplido" or "Te faltan" (spec
 * 023 AC5, AC9, D19; neither with `ed_soft_stop`, AC11) and the share of other drinks (AC6). With
 * `onPress` (Today's card) it opens the day's detail (AC7). "Te faltan" only on today (`showLeft`):
 * on a day gone by it is not something to act on.
 */
export function WaterSummary({
  view,
  source,
  units,
  showLeft = true,
  compact = false,
  onPress,
}: {
  view: WaterDayView;
  source: WaterTarget['source'];
  units: Units;
  showLeft?: boolean;
  /** Today's tile (spec 039): a smaller figure. */
  compact?: boolean;
  onPress?: () => void;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const fmt = useWaterFormat(units);
  const c = t.water.card;
  const total = fmt.parts(view.totalMl);
  const target = view.targetMl === null ? null : fmt.parts(view.targetMl);
  const label = target
    ? format(c.progressA11y, { total: total.value, target: target.value, unit: target.unit })
    : format(c.drunkA11y, { total: total.value, unit: total.unit });

  const content = (
    <>
      <AppText
        variant={compact ? 'figure' : 'display'}
        weight="bold"
        accessibilityLabel={onPress ? undefined : label}
        testID="water-total"
      >
        {target
          ? format(c.progress, { total: total.value, target: target.value, unit: target.unit })
          : format(c.drunk, { total: total.value, unit: total.unit })}
      </AppText>
      {view.targetMl === null ? null : (
        <View
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={view.targetMl}
          aria-valuenow={Math.min(view.totalMl, view.targetMl)}
          style={[styles.track, { backgroundColor: colors.surfaceMuted }]}
          testID="water-bar"
        >
          <View
            style={[
              styles.fill,
              { backgroundColor: colors.primary, width: `${view.fraction * 100}%` },
            ]}
          />
        </View>
      )}
      {view.reached ? (
        <AppText weight="semibold" testID="water-reached">
          ✓ {c.reached}
        </AppText>
      ) : showLeft && view.leftMl !== null ? (
        <AppText tone="muted" testID="water-left">
          {format(c.left, fmt.parts(view.leftMl))}
        </AppText>
      ) : null}
      {source === 'custom' ? (
        <AppText variant="caption" tone="muted" testID="water-own-target">
          {t.water.ownTarget.own}
        </AppText>
      ) : null}
      {view.foodLogMl > 0 ? (
        <AppText variant="caption" tone="muted" testID="water-from-drinks">
          {format(c.fromDrinks, fmt.parts(view.foodLogMl))}
        </AppText>
      ) : null}
    </>
  );

  if (!onPress) return <View style={styles.gap}>{content}</View>;
  return (
    <Pressable
      role="link"
      accessibilityLabel={label}
      accessibilityHint={c.openDetail}
      onPress={onPress}
      style={({ pressed }) => [styles.gap, { opacity: pressed ? 0.7 : 1 }]}
      testID="water-open-detail"
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.xs },
  track: { height: 8, borderRadius: tokens.radius.full, overflow: 'hidden' },
  fill: { height: 8, borderRadius: tokens.radius.full },
});
