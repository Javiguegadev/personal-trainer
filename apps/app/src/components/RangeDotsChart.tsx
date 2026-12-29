import { formatShortDate, type HeartHistory, type HeartMetric } from '@pt/core';
import { tokens } from '@pt/ui';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type HostInstance } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { useHeartText } from '@/hooks/useHeartHistory';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { heartChartModel } from '@/lib/heartChart';
import { nearestPoint } from '@/lib/weightChart';
import { AppText } from './AppText';

const HEIGHT = 170;
const BOX = { left: 36, right: 8, top: 10, bottom: 24 };

/**
 * One heart value over 28 days (spec 041 AC15): a dot a day over the band of the usual range. The dots are
 * not joined, and a day without a value is a gap. A tap tells the closest one; the whole chart has a text
 * alternative.
 */
export function RangeDotsChart({
  metric,
  history,
}: {
  metric: HeartMetric;
  history: HeartHistory;
}) {
  const { t, format, locale } = useI18n();
  const { colors, scheme } = useTheme();
  const text = useHeartText();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const chartRef = useRef<HostInstance>(null);
  const h = t.healthTab.heart;
  const color = tokens.area[scheme].heart;
  const { series, comparison } = history;
  const range = comparison.kind === 'known' ? comparison.range : null;
  const model =
    width > 0 ? heartChartModel(series, range, { ...BOX, width, height: HEIGHT }) : null;
  const shown = model?.points.find((p) => p.localDate === selected);
  const label = model
    ? [
        format(h.chartLabel, {
          count: String(model.points.length),
          min: text.value(metric, model.min),
          max: text.value(metric, model.max),
        }),
        text.range(metric, history),
      ]
        .filter(Boolean)
        .join(' ')
    : '';
  return (
    <View style={styles.wrap} testID={`heart-chart-${metric}`}>
      <AppText variant="caption" tone="muted" aria-live="polite" accessibilityLiveRegion="polite">
        {shown
          ? format(t.progress.selected, {
              date: formatShortDate(shown.localDate, locale),
              value: text.value(metric, shown.value),
            })
          : h.chartHint}
      </AppText>
      <View
        role="img"
        accessible
        aria-label={label}
        accessibilityLabel={label}
        ref={chartRef}
        style={{ height: HEIGHT }}
        onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
      >
        {model ? (
          <>
            <Pressable
              accessible={false}
              onPress={(event) => {
                const { pageX } = event.nativeEvent;
                chartRef.current?.measureInWindow((left) =>
                  setSelected(nearestPoint(model.points, pageX - left)?.localDate ?? null),
                );
              }}
            >
              <Svg width={width} height={HEIGHT}>
                {model.band ? (
                  <Rect
                    x={BOX.left}
                    y={model.band.y}
                    width={width - BOX.left - BOX.right}
                    height={model.band.height}
                    fill={color}
                    opacity={0.18}
                  />
                ) : null}
                {model.ticks.map((tick) => (
                  <Line
                    key={tick.y}
                    x1={BOX.left}
                    x2={width - BOX.right}
                    y1={tick.y}
                    y2={tick.y}
                    stroke={colors.border}
                    strokeWidth={1}
                  />
                ))}
                {model.points.map((p) => (
                  <Circle
                    key={p.localDate}
                    cx={p.x}
                    cy={p.y}
                    r={p.localDate === selected ? 6 : 4}
                    fill={color}
                    stroke={p.localDate === selected ? colors.text : colors.surface}
                    strokeWidth={2}
                  />
                ))}
              </Svg>
            </Pressable>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              {model.ticks.map((tick) => (
                <AppText
                  key={tick.y}
                  variant="caption"
                  tone="muted"
                  style={[styles.tick, { top: tick.y - 10 }]}
                >
                  {String(tick.value)}
                </AppText>
              ))}
              <AppText variant="caption" tone="muted" style={[styles.date, { left: BOX.left }]}>
                {formatShortDate(series[0]!.localDate, locale)}
              </AppText>
              <AppText variant="caption" tone="muted" style={[styles.date, { right: BOX.right }]}>
                {formatShortDate(series.at(-1)!.localDate, locale)}
              </AppText>
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: tokens.space.xs },
  tick: { position: 'absolute', left: 0, width: BOX.left - 6, textAlign: 'right' },
  date: { position: 'absolute', bottom: 0 },
});
