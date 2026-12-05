export const THEME_MODES = [
  { id: 'light', label: 'Light', description: 'Crisp light canvas (#F8FAFC)' },
  { id: 'dark', label: 'Dark', description: 'Deep slate night canvas (#0F172A)' },
  { id: 'system', label: 'System Default', description: 'Matches your device appearance' },
];

export const COLOR_THEMES = {
  'royal-violet': {
    id: 'royal-violet',
    name: 'Royal Violet',
    badge: 'Default',
    primary: '#4F46E5',
    secondary: '#7C3AED',
    accent: '#06B6D4',
    chartColors: ['#4F46E5', '#7C3AED', '#06B6D4', '#10B981', '#F59E0B', '#EF4444', '#6366F1'],
    gradientPreview: 'linear-gradient(135deg, #4F46E5, #7C3AED, #06B6D4)',
  },
  'money-green': {
    id: 'money-green',
    name: 'Money Green',
    badge: 'Wealth',
    primary: '#047857',
    secondary: '#10B981',
    accent: '#FBBF24',
    chartColors: ['#047857', '#10B981', '#FBBF24', '#0EA5E9', '#F59E0B', '#EF4444', '#34D399'],
    gradientPreview: 'linear-gradient(135deg, #047857, #10B981, #FBBF24)',
  },
  'sunset-energy': {
    id: 'sunset-energy',
    name: 'Sunset Energy',
    badge: 'Vibrant',
    primary: '#DB2777',
    secondary: '#F97316',
    accent: '#FACC15',
    chartColors: ['#DB2777', '#F97316', '#FACC15', '#10B981', '#F59E0B', '#EF4444', '#EC4899'],
    gradientPreview: 'linear-gradient(135deg, #DB2777, #F97316, #FACC15)',
  },
};

export const COLOR_THEME_LIST = Object.values(COLOR_THEMES);

export const DEFAULT_THEME_MODE = 'system';
export const DEFAULT_COLOR_THEME = 'royal-violet';

export function resolveSystemDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveMode(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return resolveSystemDark() ? 'dark' : 'light';
}

export function applyThemeToDocument(mode, palette) {
  if (typeof document === 'undefined') return 'light';
  const resolved = resolveMode(mode);
  const safePalette = COLOR_THEMES[palette] ? palette : DEFAULT_COLOR_THEME;
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.setAttribute('data-theme', safePalette);
  root.setAttribute('data-mode', mode);

  // Sync mobile browser status bar / chrome color to active palette & mode
  if (typeof document.querySelector === 'function') {
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute(
        'content',
        resolved === 'dark' ? '#0F172A' : COLOR_THEMES[safePalette].primary
      );
    }
  }
  return resolved;
}
