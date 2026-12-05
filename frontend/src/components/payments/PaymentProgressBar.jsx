import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';

const STEPS = [
  { id: 1, label: 'Recipient' },
  { id: 2, label: 'Review' },
  { id: 3, label: 'PIN Verification' },
  { id: 4, label: 'Trust Check', conditional: true },
  { id: 5, label: 'Confirmation' },
  { id: 6, label: 'Result' },
];

export default function PaymentProgressBar({ currentStep = 1, trustSkipped = false }) {
  const reduced = useReducedMotion();

  return (
    <nav aria-label="Payment progress" className="w-full">
      <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6">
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
                      borderColor: 'var(--sp-primary)',
                      backgroundColor: 'var(--sp-primary-soft)',
                      color: 'var(--sp-primary-ink)',
                    }
                  : completed
                  ? {
                      borderColor: 'color-mix(in srgb, var(--sp-success) 38%, transparent)',
                      backgroundColor: 'var(--sp-success-soft)',
                      color: 'var(--sp-success-ink)',
                    }
                  : undefined
              }
              className={`sp-surface flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] font-semibold ${
                active
                  ? 'font-bold shadow-xs'
                  : skipped
                  ? 'border-dashed border-[var(--sp-border)] bg-[var(--sp-surface-muted)] text-[var(--sp-muted)] opacity-75'
                  : completed
                  ? ''
                  : 'border-[var(--sp-border)] bg-[var(--sp-surface)] text-[var(--sp-muted)]'
              }`}
            >
              <span
                style={
                  active
                    ? { background: 'var(--sp-btn-gradient)', color: '#FFFFFF' }
                    : completed
                    ? { backgroundColor: 'var(--sp-success)', color: '#FFFFFF' }
                    : undefined
                }
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                  active || completed ? '' : 'bg-[var(--sp-surface-muted)] text-[var(--sp-muted)]'
                }`}
              >
                {completed && !skipped ? <Check className="h-3 w-3" /> : step.id}
              </span>
              <span className="truncate">
                {step.label}
                {skipped ? ' (Skipped)' : ''}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </nav>
  );
}
