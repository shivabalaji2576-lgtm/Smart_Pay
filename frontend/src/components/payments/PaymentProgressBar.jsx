import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Lock } from 'lucide-react';

const STEPS = [
  { id: 1, label: 'Recipient' },
  { id: 2, label: 'Review' },
  { id: 3, label: 'PIN Verify' },
  { id: 4, label: 'Trust Check', conditional: true },
  { id: 5, label: 'Confirm' },
  { id: 6, label: 'Result' },
];

export default function PaymentProgressBar({ currentStep = 1, trustSkipped = false }) {
  const reduced = useReducedMotion();
  const pct = Math.min(100, Math.max(0, Math.round(((currentStep - 1) / (STEPS.length - 1)) * 100)));

  return (
    <nav aria-label="Payment progress" className="sp-glass-card w-full rounded-2xl p-2.5">
      <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider">
        <span className="sp-glass-emerald-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold">
          <Lock className="h-3 w-3" /> 256-Bit Secured
        </span>
        <span className="sp-glass-pill rounded-full px-2.5 py-0.5 text-[10px] font-bold">
          Step {currentStep} / {STEPS.length}
        </span>
      </div>

      <div className="mb-2.5 h-1 w-full overflow-hidden rounded-full bg-white/40 dark:bg-white/10">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${pct}%`,
            background: 'linear-gradient(90deg, #0F766E 0%, #14B8A6 100%)',
          }}
        />
      </div>

      <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {STEPS.map((step) => {
          const skipped = step.id === 4 && trustSkipped;
          const completed = currentStep > step.id;
          const active = currentStep === step.id;

          return (
            <motion.li
              key={step.id}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0.05 : 0.2 }}
              style={
                active
                  ? {
                      borderColor: '#0D9488',
                      backgroundColor: 'rgba(255, 255, 255, 0.92)',
                      color: '#0F172A',
                    }
                  : completed
                  ? {
                      borderColor: 'rgba(16, 185, 129, 0.35)',
                      backgroundColor: 'rgba(16, 185, 129, 0.16)',
                      color: 'var(--sp-success-ink)',
                    }
                  : undefined
              }
              className={`flex items-center gap-1 rounded-xl border px-1.5 py-1.5 text-[10px] font-semibold backdrop-blur-xs sm:gap-1.5 sm:px-2 sm:text-[11px] ${
                active
                  ? 'font-bold shadow-sm'
                  : skipped
                  ? 'border-dashed border-white/40 bg-white/25 text-[var(--sp-muted)] opacity-70 dark:border-white/15 dark:bg-white/5'
                  : completed
                  ? ''
                  : 'border-white/45 bg-white/30 text-[var(--sp-muted)] dark:border-white/12 dark:bg-white/5'
              }`}
            >
              <span
                style={
                  active
                    ? { background: '#0F766E', color: '#FFFFFF' }
                    : completed
                    ? { backgroundColor: '#10B981', color: '#FFFFFF' }
                    : undefined
                }
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                  active || completed ? '' : 'bg-white/55 text-[var(--sp-muted)] dark:bg-white/10'
                }`}
              >
                {completed && !skipped ? <Check className="h-2.5 w-2.5" /> : step.id}
              </span>
              <span className="truncate">
                {step.label}
                {skipped ? ' (Skip)' : ''}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </nav>
  );
}
