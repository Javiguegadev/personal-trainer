import { describe, expect, it } from 'vitest';
import { tokens, type Palette } from './tokens';

/** WCAG 2.x relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS: [keyof Palette, keyof Palette][] = [
  ['text', 'background'],
  ['text', 'surface'],
  ['text', 'surfaceMuted'],
  ['textMuted', 'background'],
  ['textMuted', 'surface'],
  ['textMuted', 'surfaceMuted'],
  ['text', 'primarySurface'],
  ['textMuted', 'primarySurface'],
  ['primary', 'background'],
  ['onPrimary', 'primary'],
  ['primary', 'surface'],
  ['danger', 'surface'],
  ['danger', 'dangerSurface'],
  ['warning', 'warningSurface'],
  ['info', 'infoSurface'],
  ['success', 'successSurface'],
];

describe.each(['light', 'dark'] as const)('%s palette', (scheme) => {
  const palette = tokens.palette[scheme];
  it.each(PAIRS)('%s on %s meets WCAG AA (4.5:1)', (fg, bg) => {
    expect(contrast(palette[fg], palette[bg])).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(['light', 'dark'] as const)('%s graphics (spec 037 AC2)', (scheme) => {
  const { surface } = tokens.palette[scheme];
  it.each(Object.entries({ ...tokens.area[scheme], ...tokens.macro[scheme] }))(
    '%s stands out on a card (3:1)',
    (_, color) => {
      expect(contrast(color, surface)).toBeGreaterThanOrEqual(3);
    },
  );
});

describe('league badges', () => {
  it.each(Object.entries(tokens.league))(
    '%s text on its fill meets WCAG AA (4.5:1)',
    (_, badge) => {
      expect(contrast(badge.text, badge.fill)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
