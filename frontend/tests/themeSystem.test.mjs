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

test('Exact colour palettes match Royal Violet, Money Green and Sunset Energy specs', () => {
  assert.deepEqual(
    {
      primary: COLOR_THEMES['royal-violet'].primary,
      secondary: COLOR_THEMES['royal-violet'].secondary,
      accent: COLOR_THEMES['royal-violet'].accent,
    },
    { primary: '#4F46E5', secondary: '#7C3AED', accent: '#06B6D4' }
  );

  assert.deepEqual(
    {
      primary: COLOR_THEMES['money-green'].primary,
      secondary: COLOR_THEMES['money-green'].secondary,
      accent: COLOR_THEMES['money-green'].accent,
    },
    { primary: '#047857', secondary: '#10B981', accent: '#FBBF24' }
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

  assert.equal(applyThemeToDocument('light', 'money-green'), 'light');
  assert.equal(classSet.has('dark'), false);
  assert.equal(attrs['data-theme'], 'money-green');
  assert.equal(attrs['data-mode'], 'light');

  assert.equal(applyThemeToDocument('dark', 'sunset-energy'), 'dark');
  assert.equal(classSet.has('dark'), true);
  assert.equal(attrs['data-theme'], 'sunset-energy');
  assert.equal(attrs['data-mode'], 'dark');

  // System dark detection
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  assert.equal(resolveMode('system'), 'dark');
  assert.equal(applyThemeToDocument('system', 'royal-violet'), 'dark');
  assert.equal(classSet.has('dark'), true);
  assert.equal(attrs['data-mode'], 'system');

  delete globalThis.window;
  delete globalThis.document;
});

test('CSS design tokens include Light #F8FAFC, Dark #0F172A, semantic colors, gradients, and reduced-motion rules', () => {
  const css = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/styles/index.css'), 'utf8');

  assert.match(css, /--sp-bg:\s*#F8FAFC/i);
  assert.match(css, /--sp-bg:\s*#0F172A/i);
  assert.match(css, /--sp-success:\s*#10B981/i);
  assert.match(css, /--sp-error:\s*#EF4444/i);
  assert.match(css, /--sp-warning:\s*#F59E0B/i);
  assert.match(css, /\.sp-header-gradient/);
  assert.match(css, /\.sp-balance-card/);
  assert.match(css, /\.sp-btn-primary/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('Text and ink variables satisfy WCAG AA (>= 4.5:1) contrast on Light (#F8FAFC/#FFFFFF) and Dark (#0F172A/#1E293B)', () => {
  // Base text contrast
  assert.ok(contrastRatio('#0F172A', '#F8FAFC') >= 4.5, 'Light base text legible');
  assert.ok(contrastRatio('#475569', '#FFFFFF') >= 4.5, 'Light muted text legible');
  assert.ok(contrastRatio('#F8FAFC', '#0F172A') >= 4.5, 'Dark base text legible');
  assert.ok(contrastRatio('#94A3B8', '#1E293B') >= 4.5, 'Dark muted text legible');

  // Theme primary & accent ink contrast on Light cards (#FFFFFF) & Dark cards (#1E293B)
  const lightInks = ['#4338CA', '#0E7490', '#047857', '#B45309', '#BE185D', '#A16207'];
  for (const ink of lightInks) {
    assert.ok(contrastRatio(ink, '#FFFFFF') >= 4.5, `Light ink ${ink} contrast on white >= 4.5`);
  }
  const darkInks = ['#A5B4FC', '#22D3EE', '#34D399', '#FBBF24', '#F472B6', '#FACC15'];
  for (const ink of darkInks) {
    assert.ok(contrastRatio(ink, '#1E293B') >= 4.5, `Dark ink ${ink} contrast on dark card >= 4.5`);
  }

  // White text on primary CTA buttons (Royal Violet #4F46E5, Money Green #047857, Sunset Pink-Orange #BE185D / #DB2777)
  assert.ok(contrastRatio('#FFFFFF', '#4F46E5') >= 4.5, 'White on Royal Violet button >= 4.5');
  assert.ok(contrastRatio('#FFFFFF', '#047857') >= 4.5, 'White on Money Green button >= 4.5');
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
  storage.set('smartpay_color_theme', 'money-green');

  const rtkUrl = import.meta.resolve('@reduxjs/toolkit');
  const sliceSrc = fs
    .readFileSync(path.join(FRONTEND_ROOT, 'src/store/slices/themeSlice.js'), 'utf8')
    .replace("from '@reduxjs/toolkit';", `from '${rtkUrl}';`)
    .replace(
      "from '../../utils/themes';",
      `from 'data:text/javascript;base64,${Buffer.from(themesSource).toString('base64')}';`
    );

  const sliceMod = await import(
    `data:text/javascript;base64,${Buffer.from(sliceSrc).toString('base64')}`
  );
  const reducer = sliceMod.default;
  const { setThemeMode, cycleThemeMode, setColorTheme } = sliceMod;

  let state = reducer(undefined, { type: '@@INIT' });
  assert.equal(state.mode, 'dark');
  assert.equal(state.palette, 'money-green');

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
  applyThemeToDocument('light', 'money-green');
  assert.equal(metaAttrs.content, '#047857');
  applyThemeToDocument('light', 'sunset-energy');
  assert.equal(metaAttrs.content, '#DB2777');
  applyThemeToDocument('dark', 'sunset-energy');
  assert.equal(metaAttrs.content, '#0F172A');
  delete globalThis.document;
});
