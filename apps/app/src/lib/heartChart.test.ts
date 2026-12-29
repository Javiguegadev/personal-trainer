import { describe, expect, it } from 'vitest';
import { heartChartModel, rangeBarPosition } from './heartChart';

const box = { width: 340, height: 180, left: 40, right: 0, top: 10, bottom: 20 };
const range = { low: 52, median: 56, high: 60 };
const series = [
  { localDate: '2026-12-27', value: 50 },
  { localDate: '2026-12-28', value: null },
  { localDate: '2026-12-29', value: 60 },
];

describe('heartChartModel (spec 041 AC15)', () => {
  it('leaves a gap for a day without a value', () => {
    const model = heartChartModel(series, range, box)!;
    expect(model.points.map((p) => [p.localDate, p.x])).toEqual([
      ['2026-12-27', 40],
      ['2026-12-29', 340],
    ]);
    expect([model.min, model.max]).toEqual([50, 60]);
  });

  it('puts the band on the same axis as the dots', () => {
    const model = heartChartModel(series, range, box)!;
    expect(model.band!.y).toBeCloseTo(model.points[1]!.y);
    expect(model.points[0]!.y).toBeGreaterThan(model.band!.y + model.band!.height);
    expect(heartChartModel(series, null, box)!.band).toBeNull();
  });

  it('is null without values', () => {
    expect(heartChartModel([{ localDate: '2026-12-29', value: null }], null, box)).toBeNull();
  });
});

describe('rangeBarPosition (spec 041 AC13)', () => {
  it('puts the range in the middle half and keeps far values on the bar', () => {
    expect([52, 56, 60, 40, 90].map((v) => rangeBarPosition(v, range))).toEqual([
      0.25, 0.5, 0.75, 0, 1,
    ]);
  });
});
