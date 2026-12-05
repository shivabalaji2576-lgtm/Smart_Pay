import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { getStatusTone } from '../../utils/format';
import { ShimmerBlock } from './MotionPrimitives';

export function SmartPayLogo({ compact = false, animateLogo = false }) {
  const reduced = useReducedMotion();

  return (
    <div className="flex items-center gap-2.5">
      <motion.div
        whileHover={reduced ? undefined : { scale: 1.06, rotate: -3 }}
        initial={animateLogo && !reduced ? { scale: 0.75, opacity: 0 } : false}
        animate={animateLogo ? { scale: 1, opacity: 1 } : undefined}
        transition={{ type: 'spring', stiffness: 420, damping: 22 }}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-md"
        style={{
          background: 'var(--sp-hero-gradient)',
          boxShadow: '0 8px 18px -4px var(--sp-glow)',
        }}
      >
        <ShieldCheck className="h-5 w-5" />
      </motion.div>
      {!compact && (
        <div>
          <span className="text-lg font-extrabold tracking-tight text-[var(--sp-text)]">
            Smart<span style={{ color: 'var(--sp-primary-ink)' }}>Pay</span>
          </span>
          <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--sp-muted)]">
            Simulated Fintech
          </p>
        </div>
      )}
    </div>
  );
}

export function Card({ children, className = '', padding = 'p-5', animateIn = false }) {
  const reduced = useReducedMotion();
  const baseClass = `sp-card rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface)] text-[var(--sp-text)] shadow-sm ${padding} ${className}`;

  if (animateIn) {
    return (
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1] }}
        className={baseClass}
      >
        {children}
      </motion.div>
    );
  }

  return <div className={baseClass}>{children}</div>;
}

export function Badge({ children, tone, status }) {
  const resolved = tone || getStatusTone(status || children);
  const styleMap = {
    success: {
      backgroundColor: 'var(--sp-success-soft)',
      color: 'var(--sp-success-ink)',
      borderColor: 'color-mix(in srgb, var(--sp-success) 35%, transparent)',
    },
    warning: {
      backgroundColor: 'var(--sp-warning-soft)',
      color: 'var(--sp-warning-ink)',
      borderColor: 'color-mix(in srgb, var(--sp-warning) 35%, transparent)',
    },
    error: {
      backgroundColor: 'var(--sp-error-soft)',
      color: 'var(--sp-error-ink)',
      borderColor: 'color-mix(in srgb, var(--sp-error) 35%, transparent)',
    },
    indigo: {
      backgroundColor: 'var(--sp-primary-soft)',
      color: 'var(--sp-primary-ink)',
      borderColor: 'color-mix(in srgb, var(--sp-primary) 35%, transparent)',
    },
    teal: {
      backgroundColor: 'var(--sp-accent-soft)',
      color: 'var(--sp-accent-ink)',
      borderColor: 'color-mix(in srgb, var(--sp-accent) 35%, transparent)',
    },
    neutral: {
      backgroundColor: 'var(--sp-surface-muted)',
      color: 'var(--sp-muted)',
      borderColor: 'var(--sp-border)',
    },
  };

  return (
    <span
      style={styleMap[resolved] || styleMap.neutral}
      className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold"
    >
      {children}
    </span>
  );
}

export function SkeletonCard({ lines = 3, className = '' }) {
  return (
    <Card className={className}>
      <ShimmerBlock className="h-4 w-1/3 rounded-lg" />
      <div className="mt-4 space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <ShimmerBlock
            key={idx}
            className={`h-3 rounded-lg ${idx === lines - 1 ? 'w-3/4' : 'w-full'}`}
          />
        ))}
      </div>
    </Card>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="sp-surface flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--sp-border)] bg-[var(--sp-surface-muted)] px-6 py-10 text-center">
      {Icon && (
        <div
          className="mb-3 flex h-12 w-12 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }}
        >
          <Icon className="h-6 w-6" />
        </div>
      )}
      <h3 className="text-sm font-semibold text-[var(--sp-text)]">{title}</h3>
      {description && (
        <p className="mt-1 max-w-md text-xs text-[var(--sp-muted)]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
