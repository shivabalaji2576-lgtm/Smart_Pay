import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'framer-motion';
import { ShieldCheck, XCircle, AlertCircle, Clock, ServerCrash } from 'lucide-react';
import { formatINR } from '../../utils/format';
import { useSmartPayTheme } from '../../hooks/useSmartPayTheme';
import { BANK_ROOM_BACKDROP_URL } from '../../utils/themes';

export function MotionRoot({ children }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/**
 * Splash Screen Logo Zoom + Fade-In (used on initial launch and auth loading)
 */
export function SplashScreen({ visible = true, subtitle = 'Initializing Secure Wallet...' }) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="sp-splash"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: reduced ? 0.1 : 0.28, ease: 'easeOut' } }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/55 backdrop-blur-xl"
        >
          <div className="relative flex flex-col items-center">
            {!reduced && (
              <motion.div
                initial={{ scale: 0.7, opacity: 0.2 }}
                animate={{ scale: [0.9, 1.25, 1.05], opacity: [0.35, 0.65, 0.4] }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
                className="pointer-events-none absolute -inset-8 rounded-full blur-2xl"
                style={{ background: 'var(--sp-hero-gradient)' }}
              />
            )}

            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.65 }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, scale: [0.65, 1.06, 1] }}
              transition={{ duration: reduced ? 0.15 : 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="relative flex h-20 w-20 items-center justify-center rounded-3xl text-white shadow-2xl"
              style={{
                background: 'var(--sp-hero-gradient)',
                boxShadow: '0 20px 44px -10px var(--sp-glow)',
              }}
            >
              <ShieldCheck className="h-10 w-10" />
            </motion.div>

            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduced ? 0 : 0.16, duration: 0.32 }}
              className="relative mt-4 text-center"
            >
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--sp-text)]">
                Smart<span style={{ color: 'var(--sp-primary-ink)' }}>Pay</span>
              </h1>
              <p className="mt-1 text-xs font-medium text-[var(--sp-muted)]">{subtitle}</p>
            </motion.div>

            <motion.div
              className="mt-5 h-1 w-32 overflow-hidden rounded-full bg-[var(--sp-border)]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.1 }}
            >
              <motion.div
                className="h-full rounded-full"
                style={{ background: 'var(--sp-hero-gradient)' }}
                initial={{ x: '-100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: reduced ? 0.15 : 0.68, ease: 'easeInOut' }}
              />
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Slowly moving gradient background with floating glowing circles.
 * Automatically disables continuous drift under Reduce Motion.
 */
export function AmbientBackground() {
  const reduced = useReducedMotion();
  const { palette, isDark } = useSmartPayTheme();
  const [imageFailed, setImageFailed] = useState(false);

  const photoFilter = isDark
    ? 'saturate(0.88) brightness(0.82)'
    : 'sepia(0.05) saturate(0.92) brightness(0.98)';

  const diagonalOverlay = (() => {
    if (palette === 'retro-futurism') {
      return isDark
        ? 'linear-gradient(135deg, rgba(16, 8, 28, 0.42) 0%, rgba(44, 16, 62, 0.3) 50%, rgba(8, 26, 38, 0.44) 100%)'
        : 'linear-gradient(135deg, rgba(162, 28, 175, 0.08) 0%, rgba(109, 40, 217, 0.05) 50%, rgba(6, 182, 212, 0.08) 100%)';
    }
    if (palette === 'sunset-energy') {
      return isDark
        ? 'linear-gradient(135deg, rgba(32, 10, 16, 0.42) 0%, rgba(58, 24, 14, 0.3) 50%, rgba(14, 10, 12, 0.44) 100%)'
        : 'linear-gradient(135deg, rgba(219, 39, 119, 0.07) 0%, rgba(249, 115, 22, 0.08) 52%, rgba(24, 24, 27, 0.09) 100%)';
    }
    return isDark
      ? 'linear-gradient(135deg, rgba(9, 9, 11, 0.3) 0%, rgba(14, 14, 18, 0.18) 50%, rgba(5, 5, 8, 0.36) 100%)'
      : 'linear-gradient(135deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0.02) 50%, rgba(9, 9, 11, 0.08) 100%)';
  })();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--sp-bg)]"
    >
      {!imageFailed && (
        <img
          src={BANK_ROOM_BACKDROP_URL}
          alt=""
          onError={() => setImageFailed(true)}
          className="absolute inset-0 h-full w-full scale-[1.01] object-cover object-[center_50%] transition-all duration-500"
          style={{ filter: photoFilter }}
        />
      )}

      <div
        className="absolute inset-0 transition-all duration-500"
        style={{ background: diagonalOverlay }}
      />

      {palette === 'retro-futurism' && (
        <div
          className="absolute inset-0 opacity-20 dark:opacity-28"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(6, 182, 212, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(162, 28, 175, 0.14) 1px, transparent 1px)',
            backgroundSize: '42px 42px',
          }}
        />
      )}

      {/* Subtle ambient warmth orbs */}
      <motion.div
        animate={
          reduced
            ? undefined
            : {
                x: [0, 32, -16, 0],
                y: [0, -24, 18, 0],
                scale: [1, 1.06, 0.96, 1],
              }
        }
        transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -left-24 -top-24 h-80 w-80 rounded-full opacity-20 blur-3xl dark:opacity-18"
        style={{ background: 'var(--sp-primary)' }}
      />
      <motion.div
        animate={
          reduced
            ? undefined
            : {
                x: [0, -36, 18, 0],
                y: [0, 26, -20, 0],
                scale: [1, 0.95, 1.08, 1],
              }
        }
        transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-28 right-1/4 h-96 w-96 rounded-full opacity-18 blur-3xl dark:opacity-16"
        style={{ background: 'var(--sp-accent)' }}
      />
    </div>
  );
}

/**
 * Smooth Page Transition wrapper
 */
export function PageTransition({ routeKey, children, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      key={routeKey}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.08 : 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Animated Balance / Numeric Counter
 */
export function AnimatedAmount({
  value = 0,
  isINR = true,
  duration = 0.65,
  className = '',
  prefix = '',
  suffix = '',
}) {
  const reduced = useReducedMotion();
  const numericTarget = Number(value) || 0;
  const motionVal = useMotionValue(reduced ? numericTarget : 0);
  const [display, setDisplay] = useState(reduced ? numericTarget : 0);
  const prevRef = useRef(0);

  useEffect(() => {
    if (reduced) {
      setDisplay(numericTarget);
      prevRef.current = numericTarget;
      return undefined;
    }

    motionVal.set(prevRef.current);
    const controls = animate(motionVal, numericTarget, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => setDisplay(latest),
      onComplete: () => {
        prevRef.current = numericTarget;
        setDisplay(numericTarget);
      },
    });
    return () => controls.stop();
  }, [numericTarget, duration, reduced, motionVal]);

  const formatted = isINR
    ? formatINR(Math.round(display * 100) / 100)
    : Math.round(display).toLocaleString('en-IN');

  return (
    <span className={className}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * Sequential Stagger Containers for cards sliding in one by one
 */
export function StaggerContainer({ children, className = '', delayChildren = 0.02 }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: reduced ? 0 : 0.045,
            delayChildren: reduced ? 0 : delayChildren,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className = '' }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      variants={{
        hidden: reduced ? { opacity: 0 } : { opacity: 0, y: 14 },
        visible: {
          opacity: 1,
          y: 0,
          transition: {
            duration: reduced ? 0.08 : 0.26,
            ease: [0.22, 1, 0.36, 1],
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Interactive Button with hover glow + spring tap bounce
 */
export function MotionButton({
  children,
  variant = 'primary',
  className = '',
  disabled = false,
  type = 'button',
  onClick,
  ...rest
}) {
  const reduced = useReducedMotion();

  const variantClasses =
    variant === 'primary'
      ? 'sp-btn-primary'
      : variant === 'secondary'
      ? 'sp-btn-secondary'
      : '';

  return (
    <motion.button
      type={type}
      disabled={disabled}
      onClick={onClick}
      whileHover={reduced || disabled ? undefined : { scale: 1.018 }}
      whileTap={reduced || disabled ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 460, damping: 24 }}
      className={`${variantClasses} ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

/**
 * QR Scanner Sweeping Laser Beam
 */
export function QrScannerOverlay() {
  const reduced = useReducedMotion();

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
      {/* Corner Reticle Brackets */}
      <span
        className="absolute left-4 top-4 h-7 w-7 rounded-tl-lg border-l-[3px] border-t-[3px]"
        style={{ borderColor: 'var(--sp-accent)' }}
      />
      <span
        className="absolute right-4 top-4 h-7 w-7 rounded-tr-lg border-r-[3px] border-t-[3px]"
        style={{ borderColor: 'var(--sp-accent)' }}
      />
      <span
        className="absolute bottom-4 left-4 h-7 w-7 rounded-bl-lg border-b-[3px] border-l-[3px]"
        style={{ borderColor: 'var(--sp-accent)' }}
      />
      <span
        className="absolute bottom-4 right-4 h-7 w-7 rounded-br-lg border-b-[3px] border-r-[3px]"
        style={{ borderColor: 'var(--sp-accent)' }}
      />

      {/* Sweeping Laser Line */}
      <motion.div
        initial={{ top: '12%' }}
        animate={reduced ? { top: '50%' } : { top: ['12%', '84%', '12%'] }}
        transition={
          reduced
            ? { duration: 0.1 }
            : { duration: 2.3, repeat: Infinity, ease: 'easeInOut' }
        }
        className="absolute left-5 right-5 h-0.5 rounded-full"
        style={{
          background: 'var(--sp-accent)',
          boxShadow: '0 0 16px 3px var(--sp-accent-glow), 0 0 6px var(--sp-accent)',
        }}
      />
    </div>
  );
}

// Deterministic confetti particles so renders remain pure
const CONFETTI_PIECES = [
  { angle: -85, dist: 72, size: 7, shape: 'rect', colorVar: 'var(--sp-success)' },
  { angle: -65, dist: 90, size: 6, shape: 'circle', colorVar: 'var(--sp-primary)' },
  { angle: -42, dist: 84, size: 8, shape: 'rect', colorVar: 'var(--sp-accent)' },
  { angle: -20, dist: 96, size: 6, shape: 'circle', colorVar: 'var(--sp-secondary)' },
  { angle: 5, dist: 78, size: 7, shape: 'rect', colorVar: 'var(--sp-warning)' },
  { angle: 28, dist: 92, size: 6, shape: 'circle', colorVar: 'var(--sp-success)' },
  { angle: 52, dist: 86, size: 8, shape: 'rect', colorVar: 'var(--sp-primary)' },
  { angle: 78, dist: 74, size: 6, shape: 'circle', colorVar: 'var(--sp-accent)' },
  { angle: -115, dist: 76, size: 6, shape: 'rect', colorVar: 'var(--sp-secondary)' },
  { angle: -138, dist: 90, size: 7, shape: 'circle', colorVar: 'var(--sp-accent)' },
  { angle: -162, dist: 82, size: 6, shape: 'rect', colorVar: 'var(--sp-warning)' },
  { angle: 165, dist: 78, size: 7, shape: 'circle', colorVar: 'var(--sp-primary)' },
  { angle: 138, dist: 88, size: 6, shape: 'rect', colorVar: 'var(--sp-success)' },
  { angle: 112, dist: 72, size: 8, shape: 'circle', colorVar: 'var(--sp-secondary)' },
  { angle: -102, dist: 58, size: 5, shape: 'circle', colorVar: 'var(--sp-warning)' },
  { angle: -52, dist: 62, size: 5, shape: 'rect', colorVar: 'var(--sp-primary)' },
  { angle: 42, dist: 64, size: 5, shape: 'rect', colorVar: 'var(--sp-accent)' },
  { angle: 100, dist: 60, size: 5, shape: 'circle', colorVar: 'var(--sp-success)' },
];

/**
 * Payment Success Tick with Radial Confetti Burst
 */
export function SuccessCheckWithConfetti({ size = 64 }) {
  const reduced = useReducedMotion();

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      {!reduced &&
        CONFETTI_PIECES.map((piece, idx) => {
          const rad = (piece.angle * Math.PI) / 180;
          const dx = Math.cos(rad) * piece.dist;
          const dy = Math.sin(rad) * piece.dist;
          return (
            <motion.span
              key={idx}
              initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }}
              animate={{
                x: dx,
                y: [0, dy, dy + 22],
                scale: [0, 1.15, 0.7],
                opacity: [1, 1, 0],
                rotate: (idx % 2 === 0 ? 1 : -1) * 180,
              }}
              transition={{
                duration: 0.95,
                delay: 0.08 + (idx % 4) * 0.03,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="pointer-events-none absolute"
              style={{
                width: piece.size,
                height: piece.shape === 'rect' ? piece.size * 0.55 : piece.size,
                borderRadius: piece.shape === 'circle' ? '9999px' : '2px',
                backgroundColor: piece.colorVar,
              }}
            />
          );
        })}

      <motion.div
        initial={reduced ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 18 }}
        className="relative flex h-full w-full items-center justify-center rounded-full shadow-lg"
        style={{
          backgroundColor: 'var(--sp-success-soft)',
          color: 'var(--sp-success)',
          boxShadow: '0 0 0 6px rgba(16, 185, 129, 0.14)',
        }}
      >
        <svg viewBox="0 0 36 36" className="h-9 w-9" fill="none">
          <motion.path
            d="M9.5 18.5L15.5 24.5L27 12"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: reduced ? 1 : 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: reduced ? 0.05 : 0.42, delay: 0.12, ease: 'easeOut' }}
          />
        </svg>
      </motion.div>
    </div>
  );
}

/**
 * Payment Failed / Error Horizontal Shake Effect
 */
export function FailureShakeEffect({ shakeKey = 1, children, className = '' }) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      key={shakeKey}
      animate={
        reduced || !shakeKey
          ? undefined
          : { x: [0, -10, 10, -8, 8, -4, 4, 0] }
      }
      transition={{ duration: 0.45, ease: 'easeInOut' }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function FailureStatusIcon({ variant = 'error' }) {
  const reduced = useReducedMotion();
  const Icon =
    variant === 'timeout'
      ? Clock
      : variant === 'server'
      ? ServerCrash
      : variant === 'cancelled'
      ? AlertCircle
      : XCircle;

  const isWarn = variant === 'timeout' || variant === 'cancelled';
  const bg = isWarn ? 'var(--sp-warning-soft)' : 'var(--sp-error-soft)';
  const fg = isWarn ? 'var(--sp-warning-ink)' : 'var(--sp-error-ink)';

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { scale: 0.7, opacity: 0 }}
      animate={
        reduced
          ? { opacity: 1 }
          : { scale: 1, opacity: 1, x: [0, -8, 8, -5, 5, 0] }
      }
      transition={{ duration: 0.45 }}
      className="flex h-16 w-16 items-center justify-center rounded-full"
      style={{ backgroundColor: bg, color: fg }}
    >
      <Icon className="h-8 w-8" />
    </motion.div>
  );
}

/**
 * Smooth Theme-Aware Shimmer Loading Skeleton
 */
export function ShimmerBlock({ className = 'h-4 w-full rounded-lg' }) {
  const reduced = useReducedMotion();

  return (
    <div
      className={`relative overflow-hidden bg-[var(--sp-surface-muted)] ${className}`}
    >
      {!reduced && (
        <motion.div
          animate={{ x: ['-100%', '100%'] }}
          transition={{ duration: 1.35, repeat: Infinity, ease: 'linear' }}
          className="absolute inset-y-0 w-1/2"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(255,255,255,0.32), transparent)',
          }}
        />
      )}
    </div>
  );
}
