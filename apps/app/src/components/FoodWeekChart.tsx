import type { MealItem } from '@pt/contracts';
import { foodWeek, formatNumber, formatWeekdayLongDay, type FoodDayBar } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Card } from './Card';

interface FoodWeekChartProps {
  items: readonly MealItem[];
  /** The seven days, oldest first. */
  dates: readonly string[];
  today: string;
  /** The day the screen shows. */
  selected: string;
  onSelect: (date: string) => void;
  /** Null in pregnancy: the chart has no target line. */
  targetKcal: number | null;
}

const PLOT_HEIGHT = 112;
/** A segment never disappears under its gap. */
const MIN_SEGMENT = 2;

/**
 * The kcal of the last seven days split by macro (spec 038 AC19, AC20). A bar is a button that selects
 * its day, whose figures are in the summary card above. A day over the target looks like any other.
 */
export function FoodWeekChart({
  items,
  dates,
  today,
  selected,
  onSelect,
  targetKcal,
}: FoodWeekChartProps) {
  const { t, format, locale } = useI18n();
  const { colors, scheme } = useTheme();
  const w = t.food.week;
  const { days, averageKcal } = foodWeek(items, dates, today);
  if (!days.some((day) => day.logged)) return null;

  const n = (value: number) => formatNumber(value, locale, 0);
  const top = Math.max(targetKcal ?? 0, ...days.map((day) => day.kcal), 1) * 1.05;
  const height = (kcal: number) => (kcal / top) * PLOT_HEIGHT;
  const macro = tokens.macro[scheme];
  // Carbohydrate and fat are the closest pair for a colour-blind reader: protein sits between them.
  const parts = (day: FoodDayBar) =>
    [
      ['fat', day.fatKcal, macro.fat],
      ['protein', day.proteinKcal, macro.protein],
      ['carbs', day.carbsKcal, macro.carbs],
      ['other', day.otherKcal, colors.textMuted],
    ] as const;
  const legend = [
    { key: 'carbs', label: t.targets.carbs, color: macro.carbs },
    { key: 'protein', label: t.targets.protein, color: macro.protein },
    { key: 'fat', label: t.targets.fat, color: macro.fat },
    ...(days.some((day) => day.otherKcal > 0)
      ? [{ key: 'other', label: w.other, color: colors.textMuted }]
      : []),
  ];
  const sentence = (day: FoodDayBar) => {
    const name = formatWeekdayLongDay(day.date, locale);
    if (!day.logged) return format(w.dayEmpty, { day: name });
    const main = format(w.day, {
      day: name,
      kcal: n(day.kcal),
      protein: n(day.proteinKcal),
      carbs: n(day.carbsKcal),
      fat: n(day.fatKcal),
    });
    return day.otherKcal > 0 ? `${main} ${format(w.dayOther, { other: n(day.otherKcal) })}` : main;
  };

  return (
    <Card title={w.title} testID="food-week">
      <View>
        <AppText weight="bold" testID="food-week-average">
          {averageKcal === null ? w.noAverage : format(w.average, { kcal: n(averageKcal) })}
        </AppText>
        <AppText variant="caption" tone="muted">
          {w.averageHint}
        </AppText>
      </View>
      <View role="radiogroup" aria-label={w.title} style={styles.plot}>
        {targetKcal === null ? null : (
          <View
            pointerEvents="none"
            style={[
              styles.target,
              { borderColor: colors.textMuted, bottom: LABEL_HEIGHT + height(targetKcal) },
            ]}
            testID="food-week-target"
          />
        )}
        {days.map((day) => {
          const chosen = day.date === selected;
          return (
            <Pressable
              key={day.date}
              role="radio"
              aria-checked={chosen}
              accessibilityLabel={sentence(day)}
              onPress={() => onSelect(day.date)}
              testID={`food-week-${day.date}`}
              style={({ pressed }) => [styles.day, { opacity: pressed ? 0.7 : 1 }]}
            >
              <View style={styles.bar}>
                {day.logged ? (
                  parts(day)
                    .filter(([, kcal]) => kcal > 0)
                    .map(([key, kcal, color]) => (
                      <View
                        key={key}
                        style={{
                          height: Math.max(MIN_SEGMENT, height(kcal) - 2),
                          backgroundColor: color,
                        }}
                      />
                    ))
                ) : (
                  <View style={[styles.empty, { borderColor: colors.border }]} />
                )}
              </View>
              <View
                style={[styles.label, chosen && { backgroundColor: colors.primarySurface }]}
                aria-hidden
              >
                <AppText
                  variant="caption"
                  weight={chosen ? 'bold' : 'regular'}
                  maxFontSizeMultiplier={1.3}
                >
                  {Number(day.date.slice(8))}
                </AppText>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        {legend.map((entry) => (
          <View key={entry.key} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: entry.color }]} />
            <AppText variant="caption">{entry.label}</AppText>
          </View>
        ))}
        {targetKcal === null ? null : (
          <View style={styles.legendItem}>
            <View style={[styles.targetKey, { borderColor: colors.textMuted }]} />
            <AppText variant="caption">{`${w.target}: ${n(targetKcal)} kcal`}</AppText>
          </View>
        )}
      </View>
    </Card>
  );
}

const LABEL_HEIGHT = 28;

const styles = StyleSheet.create({
  plot: { flexDirection: 'row', height: PLOT_HEIGHT + LABEL_HEIGHT },
  day: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: 20, gap: 2, borderTopLeftRadius: 4, borderTopRightRadius: 4, overflow: 'hidden' },
  empty: { height: 0, borderTopWidth: 2, borderStyle: 'dotted' },
  label: {
    height: LABEL_HEIGHT - 4,
    minWidth: 28,
    marginTop: 4,
    borderRadius: tokens.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  target: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: tokens.space.md, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  targetKey: { width: 14, borderTopWidth: 1, borderStyle: 'dashed' },
});
