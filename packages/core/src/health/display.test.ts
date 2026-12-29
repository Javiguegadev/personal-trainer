import { describe, expect, it } from 'vitest';
import { formatDistance, nightSegments, zoneRows } from './display';

describe('health values on screen (spec 040 AC15, AC16)', () => {
  it('writes a distance in the units of the user', () => {
    expect(formatDistance(8012, 'metric', 'es')).toBe('8,01 km');
    expect(formatDistance(8000, 'metric', 'es')).toBe('8 km');
    expect(formatDistance(8012, 'imperial', 'en')).toBe('4.98 mi');
  });

  it('gives the parts of a night with minutes, and none without phases', () => {
    const night = {
      startedAt: '2026-12-15T23:00:00.000Z',
      endedAt: '2026-12-16T06:00:00.000Z',
      phases: {
        lightMinutes: 240,
        deepMinutes: 60,
        remMinutes: 100,
        awakeMinutes: 0,
        awakenings: 0,
      },
    };
    expect(nightSegments(night).map((s) => s.key)).toEqual(['deep', 'light', 'rem']);
    expect(nightSegments({ ...night, phases: null })).toEqual([]);
  });

  it('gives the beats of each zone without gaps; the last one has no top', () => {
    const rows = zoneRows({ seconds: [0, 60, 120, 0, 30], estimatedMaxHr: 184 });
    expect(rows.map((r) => [r.from, r.to])).toEqual([
      [92, 110],
      [111, 128],
      [129, 147],
      [148, 165],
      [166, null],
    ]);
    expect(rows[2]!.seconds).toBe(120);
  });
});
