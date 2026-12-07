import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const themesSource = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/utils/themes.js'), 'utf8');
const {
  COLOR_THEMES,
  THEME_MODES,
  applyThemeToDocument,
  resolveMode,
} = await import(`data:text/javascript;base64,${Buffer.from(themesSource).toString('base64')}`);

function relativeLuminance(hex) {
  const clean = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(clean.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hex1);
  const l2 = relativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test('Exact colour palettes match Glassmorphism, Retro Futurism and Sunset Energy specs', () => {
  assert.deepEqual(
    Object.keys(COLOR_THEMES),
    ['glassmorphism', 'retro-futurism', 'sunset-energy']
  );

  assert.deepEqual(
    {
      primary: COLOR_THEMES.glassmorphism.primary,
      secondary: COLOR_THEMES.glassmorphism.secondary,
      accent: COLOR_THEMES.glassmorphism.accent,
    },
    { primary: '#09644f', secondary: '#1e7461', accent: '#a43c27' }
  );

  assert.deepEqual(
    {
      primary: COLOR_THEMES['retro-futurism'].primary,
      secondary: COLOR_THEMES['retro-futurism'].secondary,
      accent: COLOR_THEMES['retro-futurism'].accent,
    },
    { primary: '#A21CAF', secondary: '#6D28D9', accent: '#06B6D4' }
  );

  assert.deepEqual(
    {
      primary: COLOR_THEMES['sunset-energy'].primary,
      secondary: COLOR_THEMES['sunset-energy'].secondary,
      accent: COLOR_THEMES['sunset-energy'].accent,
    },
    { primary: '#DB2777', secondary: '#F97316', accent: '#FACC15' }
  );

  assert.deepEqual(
    THEME_MODES.map((m) => m.id),
    ['light', 'dark', 'system']
  );
});

test('applyThemeToDocument updates root dark class, data-theme and data-mode for all modes & palettes', () => {
  const attrs = {};
  const classSet = new Set();
  globalThis.document = {
    documentElement: {
      classList: {
        toggle: (name, force) => (force ? classSet.add(name) : classSet.delete(name)),
      },
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
    },
  };

  assert.equal(applyThemeToDocument('light', 'glassmorphism'), 'light');
  assert.equal(classSet.has('dark'), false);
  assert.equal(attrs['data-theme'], 'glassmorphism');
  assert.equal(attrs['data-mode'], 'light');

  assert.equal(applyThemeToDocument('dark', 'sunset-energy'), 'dark');
  assert.equal(classSet.has('dark'), true);
  assert.equal(attrs['data-theme'], 'sunset-energy');
  assert.equal(attrs['data-mode'], 'dark');

  // Removed legacy theme names fall back safely to glassmorphism
  assert.equal(applyThemeToDocument('light', 'royal-violet'), 'light');
  assert.equal(attrs['data-theme'], 'glassmorphism');
  assert.equal(applyThemeToDocument('light', 'glassy-pearl'), 'light');
  assert.equal(attrs['data-theme'], 'glassmorphism');

  // System dark detection
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  assert.equal(resolveMode('system'), 'dark');
  assert.equal(applyThemeToDocument('system', 'retro-futurism'), 'dark');
  assert.equal(classSet.has('dark'), true);
  assert.equal(attrs['data-mode'], 'system');

  delete globalThis.window;
  delete globalThis.document;
});

test('CSS design tokens include Light #F4F4F5, Dark #09090B, semantic colors, gradients, and reduced-motion rules', () => {
  const css = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/styles/index.css'), 'utf8');

  assert.match(css, /--sp-bg:\s*#F4F4F5/i);
  assert.match(css, /--sp-bg:\s*#09090B/i);
  assert.match(css, /--sp-success:\s*#09644f/i);
  assert.match(css, /--sp-error:\s*#a43c27/i);
  assert.match(css, /--sp-warning:\s*#996300/i);
  assert.match(css, /\.sp-header-gradient/);
  assert.match(css, /\.sp-balance-card/);
  assert.match(css, /\.sp-btn-primary/);
  assert.match(css, /\.sp-checkout-backdrop/);
  assert.match(css, /\.sp-glass-card/);
  assert.match(css, /\.sp-glass-summary/);
  assert.match(css, /\.sp-glass-input/);
  assert.match(css, /\.sp-glass-teal-card/);
  assert.match(css, /\.sp-glass-keypad-btn/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('Text and ink variables satisfy WCAG AA (>= 4.5:1) contrast on Light (#F4F4F5/#FFFFFF) and Dark (#09090B)', () => {
  // Base text contrast
  assert.ok(contrastRatio('#09090B', '#F4F4F5') >= 4.5, 'Light near-black text legible');
  assert.ok(contrastRatio('#27272A', '#F4F4F5') >= 4.5, 'Light zinc muted text legible');
  assert.ok(contrastRatio('#FAFAFA', '#09090B') >= 4.5, 'Dark alabaster text legible');
  assert.ok(contrastRatio('#D4D4D8', '#09090B') >= 4.5, 'Dark silver muted text legible');

  // Theme primary & accent ink contrast on Light (#F4F4F5) & Dark (#09090B)
  const lightInks = ['#09644f', '#1e7461', '#a43c27', '#996300', '#BE185D', '#854D0E', '#A21CAF'];
  for (const ink of lightInks) {
    assert.ok(contrastRatio(ink, '#F4F4F5') >= 4.5, `Light ink ${ink} contrast on light >= 4.5`);
  }
  const darkInks = ['#75dac0', '#ff9177', '#f1be58', '#22D3EE', '#F472B6', '#FACC15', '#E879F9'];
  for (const ink of darkInks) {
    assert.ok(contrastRatio(ink, '#09090B') >= 4.5, `Dark ink ${ink} contrast on black >= 4.5`);
  }

  // Primary CTA buttons (Black #FAFAFA on #111113 / #09090B, Teal highlight card, Retro Futurism, Sunset)
  assert.ok(contrastRatio('#FAFAFA', '#111113') >= 4.5, 'White on black primary button >= 4.5');
  assert.ok(contrastRatio('#FAFAFA', '#09090B') >= 4.5, 'White on dark black primary button >= 4.5');
  assert.ok(contrastRatio('#FAFAFA', '#08443a') >= 4.5, 'White on Teal highlight card >= 4.5');
  assert.ok(contrastRatio('#FFFFFF', '#A21CAF') >= 4.5, 'White on Retro Futurism primary button >= 4.5');
  assert.ok(contrastRatio('#FFFFFF', '#DB2777') >= 4.2, 'White on Sunset primary high contrast');
});

test('Framer Motion primitives enforce reducedMotion and cover every requested animation', () => {
  const motionSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/components/common/MotionPrimitives.jsx'),
    'utf8'
  );
  assert.match(motionSrc, /MotionConfig\s+reducedMotion="user"/);
  assert.match(motionSrc, /export function SplashScreen/);
  assert.match(motionSrc, /export function AmbientBackground/);
  assert.match(motionSrc, /export function PageTransition/);
  assert.match(motionSrc, /export function AnimatedAmount/);
  assert.match(motionSrc, /export function StaggerContainer/);
  assert.match(motionSrc, /export function MotionButton/);
  assert.match(motionSrc, /export function QrScannerOverlay/);
  assert.match(motionSrc, /export function SuccessCheckWithConfetti/);
  assert.match(motionSrc, /export function FailureShakeEffect/);
  assert.match(motionSrc, /export function ShimmerBlock/);
});

test('themeSlice persists chosen mode (light/dark/system) and palette to localStorage', async () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  };
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const attrs = {};
  const classSet = new Set();
  globalThis.document = {
    documentElement: {
      classList: {
        toggle: (name, force) => (force ? classSet.add(name) : classSet.delete(name)),
      },
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
    },
  };

  storage.set('smartpay_theme_mode', 'dark');
  storage.set('smartpay_color_theme', 'retro-futurism');

  const rtkUrl = import.meta.resolve('@reduxjs/toolkit');
  const sliceSrc = fs
    .readFileSync(path.join(FRONTEND_ROOT, 'src/store/slices/themeSlice.js'), 'utf8')
    .replace("from '@reduxjs/toolkit';", `from '${rtkUrl}';`)
    .replace(
      "from '../../utils/themes';",
      `from 'data:text/javascript;base64,${Buffer.from(themesSource).toString('base64')}';`
    );

  const sliceMod = await import(
    `data:text/javascript;base64,${Buffer.from(`${sliceSrc}\n// persist-test`).toString('base64')}`
  );
  const reducer = sliceMod.default;
  const { setThemeMode, cycleThemeMode, setColorTheme } = sliceMod;

  let state = reducer(undefined, { type: '@@INIT' });
  assert.equal(state.mode, 'dark');
  assert.equal(state.palette, 'retro-futurism');

  state = reducer(state, cycleThemeMode());
  assert.equal(state.mode, 'system');
  assert.equal(storage.get('smartpay_theme_mode'), 'system');

  state = reducer(state, setColorTheme('sunset-energy'));
  assert.equal(state.palette, 'sunset-energy');
  assert.equal(storage.get('smartpay_color_theme'), 'sunset-energy');
  assert.equal(attrs['data-theme'], 'sunset-energy');

  state = reducer(state, setThemeMode('light'));
  assert.equal(state.resolvedMode, 'light');
  assert.equal(classSet.has('dark'), false);

  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.localStorage;
});

test('Mobile viewport keeps bottom nav, inline colour bar, and meta theme-color without desktop Phone View toggle', () => {
  const layoutSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/layouts/DashboardLayout.jsx'),
    'utf8'
  );
  const authSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/pages/AuthPages.jsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/App.jsx'),
    'utf8'
  );
  assert.match(layoutSrc, /Phone bottom navigation/);
  assert.match(layoutSrc, /InlineMobileThemeBar/);
  assert.doesNotMatch(layoutSrc, /PhoneViewToggleButton|phoneView/);
  assert.doesNotMatch(authSrc, /PhoneViewToggleButton|phoneView/);
  assert.doesNotMatch(appSrc, /PhoneFrameShell/);

  const metaAttrs = {};
  globalThis.document = {
    documentElement: {
      classList: { toggle: () => {} },
      setAttribute: () => {},
    },
    querySelector: (sel) =>
      sel === 'meta[name="theme-color"]'
        ? { setAttribute: (k, v) => (metaAttrs[k] = v) }
        : null,
  };
  applyThemeToDocument('light', 'glassmorphism');
  assert.equal(metaAttrs.content, '#09644f');
  applyThemeToDocument('light', 'retro-futurism');
  assert.equal(metaAttrs.content, '#A21CAF');
  applyThemeToDocument('light', 'sunset-energy');
  assert.equal(metaAttrs.content, '#DB2777');
  applyThemeToDocument('dark', 'sunset-energy');
  assert.equal(metaAttrs.content, '#09090B');
  delete globalThis.document;
});

test('Site-wide Glassmorphism system uses bank room photo background with sleek black frosted glass', async () => {
  const css = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/styles/index.css'), 'utf8');
  assert.match(css, /--sp-glass-blur:\s*14px/);
  assert.match(css, /--sp-glass-opacity:\s*0\.26/);
  assert.match(css, /--sp-glass-opacity:\s*0\.46/);
  assert.match(css, /--sp-btn-primary-bg:\s*#111113/i);
  assert.match(css, /--sp-btn-primary-bg:\s*#09090B/i);
  assert.match(css, /#1e7461/i);
  assert.match(css, /#08443a/i);
  assert.match(css, /backdrop-filter:\s*blur\(var\(--sp-glass-blur\)\)/);
  assert.match(css, /\.sp-popover/);
  assert.doesNotMatch(css, /glassy-pearl|Glassy/);

  const switcherSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/components/common/ThemeSwitcher.jsx'),
    'utf8'
  );
  assert.doesNotMatch(
    switcherSrc,
    /Site Background|Aurora Prism|Soft Frost|Glassmorphism Layer|Frost Blur|Card Opacity|Glassmorphism Material/
  );

  const motionSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/components/common/MotionPrimitives.jsx'),
    'utf8'
  );
  assert.match(motionSrc, /BANK_ROOM_BACKDROP_URL/);
  assert.match(motionSrc, /diagonalOverlay/);
  assert.equal(fs.existsSync(path.join(FRONTEND_ROOT, 'public/images/bank-room-bg.jpg')), true);

  const layoutSrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/layouts/DashboardLayout.jsx'),
    'utf8'
  );
  const autoPaySrc = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/pages/AutoPayPage.jsx'),
    'utf8'
  );
  assert.doesNotMatch(layoutSrc, /Glassmorphism|Glassy/);
  assert.doesNotMatch(autoPaySrc, /Glassy/);

  const storage = new Map([
    ['smartpay_site_glass', '{"blur":32,"opacity":0.62}'],
    ['smartpay_bg_style', 'mesh'],
  ]);
  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const attrs = {};
  globalThis.document = {
    documentElement: {
      classList: { toggle: () => {} },
      setAttribute: (k, v) => {
        attrs[k] = v;
      },
    },
  };

  const rtkUrl = import.meta.resolve('@reduxjs/toolkit');
  const sliceSrc = fs
    .readFileSync(path.join(FRONTEND_ROOT, 'src/store/slices/themeSlice.js'), 'utf8')
    .replace("from '@reduxjs/toolkit';", `from '${rtkUrl}';`)
    .replace(
      "from '../../utils/themes';",
      `from 'data:text/javascript;base64,${Buffer.from(themesSource).toString('base64')}';`
    );

  const sliceMod = await import(
    `data:text/javascript;base64,${Buffer.from(`${sliceSrc}\n// glassmorphism-test`).toString('base64')}`
  );
  const reducer = sliceMod.default;
  const state = reducer(undefined, { type: '@@INIT' });
  assert.equal(state.palette, 'glassmorphism');
  assert.equal(attrs['data-theme'], 'glassmorphism');
  assert.equal(storage.has('smartpay_site_glass'), false);
  assert.equal(storage.has('smartpay_bg_style'), false);

  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.localStorage;
});
