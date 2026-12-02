export type ThemeId = 'system' | 'dark' | 'light' | 'midnight' | 'nord' | 'dracula' | 'draculadark' | 'paper';
export type AccentId = 'green' | 'blue' | 'violet' | 'orange' | 'pink';

export interface ThemeDef {
  id: ThemeId;
  label: string;
  // swatch colours for the preview: sidebar, background, line colour
  swatch: [string, string, string];
  light?: boolean;
}

export const THEMES: ThemeDef[] = [
  { id: 'system', label: 'System', swatch: ['#f2ecdf', '#fbf7ef', '#5c5a50'] },
  { id: 'paper', label: 'Paper', swatch: ['#f2ecdf', '#fbf7ef', '#5c5a50'], light: true },
  { id: 'light', label: 'Light', swatch: ['#eceef2', '#f6f7f9', '#4f5a6b'], light: true },
  { id: 'dracula', label: 'Dracula', swatch: ['#21222c', '#282a36', '#c4c7d6'] },
  { id: 'draculadark', label: 'Dracula Dark', swatch: ['#15161e', '#1b1c26', '#c4c7d6'] },
  { id: 'midnight', label: 'Midnight', swatch: ['#0e1428', '#0b1020', '#a4b0d8'] },
  { id: 'nord', label: 'Nord', swatch: ['#2b303b', '#2e3440', '#c3cad8'] },
  { id: 'dark', label: 'Dark', swatch: ['#12151b', '#0f1115', '#a3abb8'] },
];

export const ACCENTS: { id: AccentId; label: string; dark: string; light: string }[] = [
  { id: 'green', label: 'Green', dark: '#22c78a', light: '#0f9d6a' },
  { id: 'blue', label: 'Blue', dark: '#4c9aff', light: '#1f6fd1' },
  { id: 'violet', label: 'Violet', dark: '#9b8cff', light: '#6b4fd8' },
  { id: 'orange', label: 'Orange', dark: '#ff9f43', light: '#d9730d' },
  { id: 'pink', label: 'Pink', dark: '#ff6fae', light: '#d63384' },
];

const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

/** Applies the theme and accent to the document. Returns the resolved theme id. */
export const applyTheme = (theme: ThemeId, accent: AccentId): ThemeId => {
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  // System pairs Paper (light) with Dracula (dark), following the operating system.
  const resolved: ThemeId = theme === 'system' ? (prefersLight ? 'paper' : 'dracula') : theme;
  const def = THEMES.find((t) => t.id === resolved);
  const a = ACCENTS.find((x) => x.id === accent) ?? ACCENTS[0];
  const color = def?.light ? a.light : a.dark;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.setProperty('--accent', color);
  // Dark text on bright accents, white text on deep ones.
  root.style.setProperty('--accent-ink', luminance(color) > 0.34 ? '#0a1410' : '#ffffff');
  return resolved;
};
