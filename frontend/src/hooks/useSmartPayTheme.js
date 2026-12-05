import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
} from '../utils/themes';
import {
  setThemeMode,
  cycleThemeMode,
  syncSystemTheme,
  setColorTheme,
} from '../store/slices/themeSlice';

export function useSystemThemeSync() {
  const dispatch = useDispatch();
  const mode = useSelector((s) => s.theme.mode);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => dispatch(syncSystemTheme());
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, [dispatch, mode]);
}

export function useIsNarrowViewport(breakpoint = 1024) {
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleResize = () => setIsNarrow(window.innerWidth < breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);

  return isNarrow;
}

export function useSmartPayTheme() {
  const dispatch = useDispatch();
  const { mode, resolvedMode, palette } = useSelector((s) => s.theme);
  const paletteMeta = COLOR_THEMES[palette] || COLOR_THEMES[DEFAULT_COLOR_THEME];
  const isNarrow = useIsNarrowViewport(1024);

  return {
    mode,
    resolvedMode,
    isDark: resolvedMode === 'dark',
    palette,
    paletteMeta,
    chartColors: paletteMeta.chartColors,
    isPhoneUI: isNarrow,
    setMode: (m) => dispatch(setThemeMode(m)),
    cycleMode: () => dispatch(cycleThemeMode()),
    setPalette: (p) => dispatch(setColorTheme(p)),
  };
}
