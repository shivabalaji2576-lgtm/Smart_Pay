import { createSlice } from '@reduxjs/toolkit';
import {
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
  DEFAULT_THEME_MODE,
  applyThemeToDocument,
  resolveMode,
} from '../../utils/themes';

const MODE_STORAGE_KEY = 'smartpay_theme_mode';
const LEGACY_MODE_KEY = 'smartpay_theme';
const PALETTE_STORAGE_KEY = 'smartpay_color_theme';

// Clear deprecated site glass/backdrop overrides if previously saved
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('smartpay_site_glass');
    localStorage.removeItem('smartpay_bg_style');
  }
} catch {
  // ignore storage errors
}

function readInitialMode() {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY) || localStorage.getItem(LEGACY_MODE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return DEFAULT_THEME_MODE;
}

function readInitialPalette() {
  try {
    const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (saved && COLOR_THEMES[saved]) {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return DEFAULT_COLOR_THEME;
}

const initialMode = readInitialMode();
const initialPalette = readInitialPalette();
const initialResolvedMode = applyThemeToDocument(initialMode, initialPalette);

function persistKey(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // ignore
  }
}

const themeSlice = createSlice({
  name: 'theme',
  initialState: {
    mode: initialMode,
    resolvedMode: initialResolvedMode,
    palette: initialPalette,
  },
  reducers: {
    setThemeMode(state, action) {
      const next = ['light', 'dark', 'system'].includes(action.payload) ? action.payload : 'system';
      state.mode = next;
      state.resolvedMode = applyThemeToDocument(next, state.palette);
      persistKey(MODE_STORAGE_KEY, next);
    },
    cycleThemeMode(state) {
      const order = ['light', 'dark', 'system'];
      const next = order[(order.indexOf(state.mode) + 1) % order.length];
      state.mode = next;
      state.resolvedMode = applyThemeToDocument(next, state.palette);
      persistKey(MODE_STORAGE_KEY, next);
    },
    syncSystemTheme(state) {
      if (state.mode === 'system') {
        state.resolvedMode = applyThemeToDocument('system', state.palette);
      }
    },
    setColorTheme(state, action) {
      const next = COLOR_THEMES[action.payload] ? action.payload : DEFAULT_COLOR_THEME;
      state.palette = next;
      state.resolvedMode = applyThemeToDocument(state.mode, next);
      persistKey(PALETTE_STORAGE_KEY, next);
    },
    // Backwards-compatible aliases
    toggleTheme(state) {
      const order = ['light', 'dark', 'system'];
      const next = order[(order.indexOf(state.mode) + 1) % order.length];
      state.mode = next;
      state.resolvedMode = applyThemeToDocument(next, state.palette);
      persistKey(MODE_STORAGE_KEY, next);
    },
    setTheme(state, action) {
      const next = ['light', 'dark', 'system'].includes(action.payload)
        ? action.payload
        : resolveMode('system');
      state.mode = next;
      state.resolvedMode = applyThemeToDocument(next, state.palette);
      persistKey(MODE_STORAGE_KEY, next);
    },
  },
});

export const {
  setThemeMode,
  cycleThemeMode,
  syncSystemTheme,
  setColorTheme,
  toggleTheme,
  setTheme,
} = themeSlice.actions;
export default themeSlice.reducer;
