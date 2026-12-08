import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { COLOR_THEME_LIST, THEME_MODES } from '../../utils/themes';
import { useSmartPayTheme } from '../../hooks/useSmartPayTheme';

const MODE_ICON = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

/**
 * Compact 1-line Mobile Theme Swatches for Mobile Drawer & Narrow Phone Viewports
 */
export function InlineMobileThemeBar({ compact = false }) {
  const { mode, palette, setPalette, cycleMode } = useSmartPayTheme();
  const ActiveModeIcon = MODE_ICON[mode] || Monitor;

  return (
    <div className="sp-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-2.5 py-2 text-xs shadow-xs sm:px-3">
      <div className="flex min-w-0 items-center gap-1.5">
        <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sp-primary-ink)' }} />
        {!compact && <span className="text-[11px] font-bold text-[var(--sp-muted)]">Colours:</span>}
        <div className="flex flex-wrap items-center gap-1">
          {COLOR_THEME_LIST.map((theme) => {
            const active = palette === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => setPalette(theme.id)}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                  active
                    ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] text-[var(--sp-text)]'
                    : 'border-[var(--sp-border)] text-[var(--sp-muted)]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: theme.gradientPreview }}
                />
                <span>
                  {theme.id === 'retro-futurism'
                    ? 'Retro'
                    : theme.id === 'glassmorphism'
                    ? 'Liquid'
                    : theme.name.split(' ')[1] || theme.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={cycleMode}
        title={`Mode: ${mode} (tap to cycle)`}
        className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--sp-surface-muted)] px-2 py-1 text-[10px] font-bold text-[var(--sp-text)]"
      >
        <ActiveModeIcon className="h-3 w-3" style={{ color: 'var(--sp-primary-ink)' }} />
        <span className="capitalize">{mode}</span>
      </button>
    </div>
  );
}

export function ThemeSwitcher({ compact = false, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const reduced = useReducedMotion();
  const { mode, palette, paletteMeta, setMode, setPalette } = useSmartPayTheme();

  useEffect(() => {
    function handleOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const ActiveModeIcon = MODE_ICON[mode] || Monitor;

  return (
    <div ref={containerRef} className="relative">
      <motion.button
        type="button"
        onClick={() => setOpen((v) => !v)}
        whileHover={reduced ? undefined : { scale: 1.03 }}
        whileTap={reduced ? undefined : { scale: 0.96 }}
        aria-label="Theme and color settings"
        title={`Theme: ${paletteMeta.name} (${mode})`}
        className="sp-surface flex shrink-0 items-center gap-1 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-2 py-1.5 text-xs font-semibold text-[var(--sp-text)] shadow-xs hover:border-[var(--sp-primary)] sm:gap-1.5 sm:px-2.5"
      >
        <span
          className="h-3.5 w-3.5 shrink-0 rounded-full ring-2 ring-white/70 dark:ring-slate-900"
          style={{ background: paletteMeta.gradientPreview }}
        />
        <ActiveModeIcon className="h-3.5 w-3.5" style={{ color: 'var(--sp-primary-ink)' }} />
        {!compact && (
          <span className="hidden xl:inline">
            {paletteMeta.name.split(' ')[0]}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            transition={{ duration: reduced ? 0.08 : 0.18, ease: 'easeOut' }}
            className={`sp-surface sp-popover absolute ${
              align === 'left' ? 'left-0' : 'right-0'
            } top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--sp-border)] p-4 shadow-2xl`}
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--sp-muted)]">
                Appearance Mode
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--sp-surface-muted)] p-1">
                {THEME_MODES.map((m) => {
                  const Icon = MODE_ICON[m.id];
                  const active = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
                        active
                          ? 'bg-[var(--sp-surface)] text-[var(--sp-primary-ink)] shadow-xs'
                          : 'text-[var(--sp-muted)] hover:text-[var(--sp-text)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{m.id === 'system' ? 'Auto' : m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--sp-muted)]">
                <Palette className="h-3.5 w-3.5" /> Color Theme
              </p>
              <div className="mt-2 space-y-1.5">
                {COLOR_THEME_LIST.map((theme) => {
                  const active = palette === theme.id;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setPalette(theme.id)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] font-bold text-[var(--sp-text)]'
                          : 'border-[var(--sp-border)] bg-transparent text-[var(--sp-text)] hover:bg-[var(--sp-surface-muted)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex -space-x-1">
                          {[theme.primary, theme.secondary, theme.accent].map((hex) => (
                            <span
                              key={hex}
                              className="h-4 w-4 rounded-full border border-white dark:border-slate-900"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div>
                          <p className="leading-tight">{theme.name}</p>
                          <p className="text-[10px] font-normal text-[var(--sp-muted)]">
                            {theme.primary} • {theme.secondary} • {theme.accent}
                          </p>
                        </div>
                      </div>
                      {active && <Check className="h-4 w-4 shrink-0" style={{ color: 'var(--sp-primary-ink)' }} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Full Theme Picker Card for Profile & Settings
 */
export function ThemePickerPanel({ onModeChange }) {
  const { mode, palette, setMode, setPalette } = useSmartPayTheme();

  return (
    <div className="space-y-4">
      <div>
        <label className="mb-2 block text-xs font-semibold text-[var(--sp-text)]">
          Display Mode (Saved Automatically)
        </label>
        <div className="grid grid-cols-3 gap-2">
          {THEME_MODES.map((m) => {
            const Icon = MODE_ICON[m.id];
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  onModeChange?.(m.id);
                }}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center text-xs font-semibold transition ${
                  active
                    ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)]'
                    : 'border-[var(--sp-border)] bg-[var(--sp-surface-muted)] text-[var(--sp-muted)] hover:text-[var(--sp-text)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="mb-2 block text-xs font-semibold text-[var(--sp-text)]">
          Accent Colour Theme
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {COLOR_THEME_LIST.map((theme) => {
            const active = palette === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => setPalette(theme.id)}
                className={`flex flex-col justify-between rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] shadow-xs'
                    : 'border-[var(--sp-border)] bg-[var(--sp-surface-muted)] hover:border-[var(--sp-primary)]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="h-6 w-full rounded-lg"
                    style={{ background: theme.gradientPreview }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[var(--sp-text)]">{theme.name}</p>
                    <p className="text-[10px] text-[var(--sp-muted)]">{theme.badge}</p>
                  </div>
                  {active && <Check className="h-4 w-4" style={{ color: 'var(--sp-primary-ink)' }} />}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
