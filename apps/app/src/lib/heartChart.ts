import type { HeartHistory, UsualRange } from '@pt/core';
import type { ChartBox } from './weightChart';

/** The least the axis spans, so a normal daily swing does not look dramatic: bpm or ms. */
const MIN_SPAN = 12;

export interface PlottedValue {
  localDate: string;
  value: number;
  x: number;
  y: number;
}

export interface HeartChartModel {
  points: PlottedValue[];
  /** The usual range as a band; null without one. */
  band: { y: number; height: number } | null;
  ticks: { y: number; value: number }[];
  min: number;
  max: number;
}

/** 28 days as dots over the band of the usual range (spec 041 AC15). A day without a value has no dot. */
export function heartChartModel(
  series: HeartHistory['series'],
  range: UsualRange | null,
  box: ChartBox,
): HeartChartModel | null {
  const known = series.flatMap((p) => (p.value === null ? [] : [p.value]));
  if (known.length === 0) return null;
  const all = range ? [...known, range.low, range.high] : known;
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const middle = (low + high) / 2;
  const half = (Math.max(high - low, MIN_SPAN) / 2) * 1.1;
  const [bottom, top] = [middle - half, middle + half];
  const width = box.width - box.left - box.right;
  const height = box.height - box.top - box.bottom;
  const y = (value: number) => box.top + ((top - value) / (top - bottom)) * height;
  return {
    points: series.flatMap(({ localDate, value }, i) =>
      value === null
        ? []
        : [{ localDate, value, x: box.left + (i / (series.length - 1)) * width, y: y(value) }],
    ),
    band: range ? { y: y(range.high), height: y(range.low) - y(range.high) } : null,
    ticks: [top, middle, bottom].map((value) => ({ y: y(value), value: Math.round(value) })),
    min: Math.min(...known),
    max: Math.max(...known),
  };
}

/**
 * Where a value stands on a bar whose middle half is the usual range (AC13), from 0 to 1. One far outside
 * stays at the end of the bar.
 */
export function rangeBarPosition(value: number, range: UsualRange): number {
  const span = range.high - range.low;
  if (span <= 0) return 0.5;
  return Math.min(1, Math.max(0, 0.25 + (0.5 * (value - range.low)) / span));
}
