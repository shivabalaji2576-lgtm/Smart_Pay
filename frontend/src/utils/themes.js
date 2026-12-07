export const THEME_MODES = [
  { id: 'light', label: 'Light', description: 'Crisp sunlit glass over bank interior' },
  { id: 'dark', label: 'Dark', description: 'Obsidian black smoked glass (#09090B)' },
  { id: 'system', label: 'System Default', description: 'Matches your device appearance' },
];

export const BANK_ROOM_BACKDROP_URL = '/images/bank-room-bg.jpg';

export const COLOR_THEMES = {
  glassmorphism: {
    id: 'glassmorphism',
    name: 'Glassmorphism',
    badge: 'Obsidian',
    primary: '#09644f',
    secondary: '#1e7461',
    accent: '#a43c27',
    chartColors: ['#a43c27', '#18181b', '#09644f', '#996300', '#1e7461', '#75dac0', '#ff9177'],
    gradientPreview: 'linear-gradient(135deg, #09090b, #18181b, #09644f)',
  },
  'retro-futurism': {
    id: 'retro-futurism',
    name: 'Retro Futurism',
    badge: 'Synthwave',
    primary: '#A21CAF',
    secondary: '#6D28D9',
    accent: '#06B6D4',
    chartColors: ['#A21CAF', '#6D28D9', '#06B6D4', '#F43F5E', '#F59E0B', '#10B981', '#22D3EE'],
    gradientPreview: 'linear-gradient(135deg, #A21CAF, #6D28D9, #06B6D4)',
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
export const DEFAULT_COLOR_THEME = 'glassmorphism';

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
        resolved === 'dark' ? '#09090B' : COLOR_THEMES[safePalette].primary
      );
    }
  }
  return resolved;
}
