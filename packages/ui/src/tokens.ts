/** Semantic colors for one color scheme. Text/background pairs meet WCAG AA (4.5:1) for body text. */
export interface Palette {
  background: string;
  surface: string;
  surfaceMuted: string;
  text: string;
  textMuted: string;
  border: string;
  /** Primary actions (filled buttons, links, focus). `onPrimary` is the text on top of it. */
  primary: string;
  onPrimary: string;
  /** The ground of what is chosen: a selected chip, tab or segment. */
  primarySurface: string;
  danger: string;
  dangerSurface: string;
  warning: string;
  warningSurface: string;
  info: string;
  infoSurface: string;
  success: string;
  successSurface: string;
}

const light: Palette = {
  background: '#f3f6f4',
  surface: '#ffffff',
  surfaceMuted: '#e3e9e5',
  text: '#111827',
  textMuted: '#4b5650',
  border: '#cfd8d2',
  primary: '#15803d',
  onPrimary: '#ffffff',
  primarySurface: '#dff3e6',
  danger: '#b91c1c',
  dangerSurface: '#fdecec',
  warning: '#92400e',
  warningSurface: '#fef3c7',
  info: '#1d4ed8',
  infoSurface: '#e8effd',
  success: '#166534',
  successSurface: '#e7f6ec',
};

const dark: Palette = {
  background: '#0b0f0d',
  surface: '#161d19',
  surfaceMuted: '#26302b',
  text: '#f4f6f4',
  textMuted: '#a3ada7',
  border: '#3b4841',
  primary: '#22c55e',
  onPrimary: '#052e16',
  primarySurface: '#12331f',
  danger: '#f87171',
  dangerSurface: '#2a1515',
  warning: '#fbbf24',
  warningSurface: '#2a2210',
  info: '#93c5fd',
  infoSurface: '#121c2b',
  success: '#4ade80',
  successSurface: '#10231a',
};

export const tokens = {
  /**
   * One colour per area of the app (spec 037 AC2), for icons and graphics only: 3:1 on a card (WCAG
   * 1.4.11), and always beside a word.
   */
  area: {
    light: {
      food: '#15803d',
      training: '#a85a08',
      sleep: '#4657c9',
      recovery: '#0f766e',
      heart: '#c42747',
      water: '#1f64c8',
    },
    dark: {
      food: '#22c55e',
      training: '#f7b84b',
      sleep: '#93a5ff',
      recovery: '#3fd3c0',
      heart: '#ff8096',
      water: '#6cb2ff',
    },
  },
  /** The macros in bars and swatches, always beside their name and grams. */
  macro: {
    light: { protein: '#2563eb', carbs: '#b86a06', fat: '#d11f4a' },
    dark: { protein: '#6ea2ff', carbs: '#f7b84b', fat: '#ff7a93' },
  },
  palette: { light, dark },
  /**
   * Weight chart (spec 003): entries as dots, the 7-day average as a line. Checked with the dataviz palette
   * validator against both surfaces (lightness, chroma, colour-blind separation, contrast).
   */
  chart: {
    light: { entries: '#2a78d6', average: '#15803d' },
    dark: { entries: '#3987e5', average: '#16a34a' },
  },
  /**
   * League badges (spec 024): a fill, its text (AA, 4.5:1) and a border that sets a light fill apart from
   * a white surface. The same in light and dark mode: the contrast is inside the badge, and the badge
   * always shows the league's name (colour is never the only signal).
   */
  league: {
    bronze: { fill: '#a0522d', text: '#ffffff', border: '#7c3f22' },
    silver: { fill: '#cbd5e1', text: '#1e293b', border: '#94a3b8' },
    gold: { fill: '#facc15', text: '#422006', border: '#ca8a04' },
    platinum: { fill: '#99f6e4', text: '#134e4a', border: '#2dd4bf' },
    diamond: { fill: '#bfdbfe', text: '#1e3a8a', border: '#60a5fa' },
    elite: { fill: '#7c3aed', text: '#ffffff', border: '#5b21b6' },
  },
  /** Marks and small boxes, fields and notices, cards and sheets, pills (spec 037 AC1, AC4). */
  radius: { sm: 8, md: 14, lg: 24, full: 999 },
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  fontSize: { caption: 13, body: 16, label: 15, subtitle: 18, figure: 22, title: 32, display: 36 },
  layout: {
    /** Content width cap on web and tablets (mobile-first: phones use the full width). */
    maxContentWidth: 560,
    /** Minimum touch target (WCAG 2.5.5 / platform guidelines). */
    minTouchTarget: 48,
  },
} as const;

export type Tokens = typeof tokens;
export type ColorScheme = keyof Tokens['palette'];
