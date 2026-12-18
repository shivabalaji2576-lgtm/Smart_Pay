import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { Delete, Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import api from '../../services/api';
import { setUser } from '../../store/slices/authSlice';
import { Card } from './UI';
import { FailureShakeEffect } from './MotionPrimitives';
import { formatINR } from '../../utils/format';
import { unlockPaymentAudio } from '../../utils/paymentSound';

/**
 * Reusable 4-digit SmartPay PIN verification modal for AutoPay mandate authorization,
 * AutoPay cycle payments, Recharges, and Bill Payments.
 * If the user has not set a transaction PIN yet, prompts inline PIN creation first.
 */
export default function TransactionPinModal({
  open,
  onClose,
  title = 'Enter 4-Digit SmartPay PIN',
  subtitle = '',
  amount = null,
  amountNote = '',
  confirmLabel = 'Verify PIN & Confirm',
  onVerifiedSubmit,
}) {
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);

  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [creatingPin, setCreatingPin] = useState(false);

  const [digits, setDigits] = useState(['', '', '', '']);
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [shakeCount, setShakeCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const inputRefs = [useRef(null), useRef(null), useRef(null), useRef(null)];
  const pinValue = digits.join('');
  const needsPinCreation = !user?.hasTransactionPin;

  useEffect(() => {
    if (open) {
      setDigits(['', '', '', '']);
      setNewPin('');
      setConfirmPin('');
      setError('');
      setSubmitting(false);
      setCreatingPin(false);
      if (user?.hasTransactionPin) {
        setTimeout(() => inputRefs[0]?.current?.focus(), 60);
      }
    }
  }, [open, user?.hasTransactionPin]);

  if (!open) return null;

  function handleBoxChange(index, rawVal) {
    const clean = rawVal.replace(/\D/g, '');
    setError('');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }
    if (clean.length > 1) {
      const filled = clean.slice(0, 4).split('');
      setDigits([filled[0] || '', filled[1] || '', filled[2] || '', filled[3] || '']);
      const focusIdx = Math.min(3, filled.length - 1);
      inputRefs[focusIdx]?.current?.focus();
      return;
    }
    const next = [...digits];
    next[index] = clean[0];
    setDigits(next);
    if (index < 3) {
      inputRefs[index + 1]?.current?.focus();
    }
  }

  function handleBoxKeyDown(index, e) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputRefs[index - 1]?.current?.focus();
    }
  }

  function handleKeypadDigit(numStr) {
    if (submitting) return;
    unlockPaymentAudio();
    setError('');
    const nextEmpty = digits.findIndex((d) => !d);
    if (nextEmpty === -1) return;
    const next = [...digits];
    next[nextEmpty] = numStr;
    setDigits(next);
    if (nextEmpty < 3) inputRefs[nextEmpty + 1]?.current?.focus();
  }

  function handleKeypadBackspace() {
    if (submitting) return;
    setError('');
    for (let i = 3; i >= 0; i -= 1) {
      if (digits[i]) {
        const next = [...digits];
        next[i] = '';
        setDigits(next);
        inputRefs[i]?.current?.focus();
        break;
      }
    }
  }

  function handleKeypadClear() {
    if (submitting) return;
    setError('');
    setDigits(['', '', '', '']);
    inputRefs[0]?.current?.focus();
  }

  async function handleCreatePin(e) {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(newPin)) {
      setError('Enter a 4-digit numeric PIN.');
      setShakeCount((c) => c + 1);
      return;
    }
    if (newPin !== confirmPin) {
      setError('PINs do not match.');
      setShakeCount((c) => c + 1);
      return;
    }
    setCreatingPin(true);
    try {
      const res = await api.post('/users/transaction-pin', { pin: newPin });
      if (res.data?.data?.user) {
        dispatch(setUser(res.data.data.user));
      }
      toast.success('4-digit SmartPay PIN created! Enter your PIN to confirm payment.');
      setNewPin('');
      setConfirmPin('');
      setDigits(['', '', '', '']);
      setTimeout(() => inputRefs[0]?.current?.focus(), 60);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create SmartPay PIN.');
      setShakeCount((c) => c + 1);
    } finally {
      setCreatingPin(false);
    }
  }

  async function handleVerifySubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (!/^\d{4}$/.test(pinValue)) {
      setError('Please enter all 4 digits of your SmartPay PIN.');
      setShakeCount((c) => c + 1);
      return;
    }

    unlockPaymentAudio();
    setSubmitting(true);
    try {
      await onVerifiedSubmit(pinValue);
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'PIN verification failed.';
      setError(msg);
      setShakeCount((c) => c + 1);
      setDigits(['', '', '', '']);
      setTimeout(() => inputRefs[0]?.current?.focus(), 60);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
      <Card variant="glass" className="max-h-[92vh] w-full max-w-md overflow-y-auto space-y-4" padding="p-6">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--sp-border)]/70 pb-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md"
              style={{ background: 'var(--sp-btn-gradient)' }}
            >
              {needsPinCreation ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
            </div>
            <div>
              <span className="sp-glass-emerald-pill mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider">
                <ShieldCheck className="h-2.5 w-2.5" /> 256-Bit Secured
              </span>
              <h3 className="text-sm font-extrabold text-[var(--sp-text)]">
                {needsPinCreation ? 'Create 4-Digit SmartPay PIN' : title}
              </h3>
              {subtitle && (
                <p className="text-[11px] text-[var(--sp-muted)]">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={submitting || creatingPin}
            onClick={onClose}
            aria-label="Close PIN modal"
            className="rounded-lg p-1 text-[var(--sp-muted)] hover:bg-[var(--sp-surface-muted)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {(amount !== null && amount !== undefined) || amountNote ? (
          <div className="sp-glass-summary flex items-center justify-between rounded-2xl px-4 py-3 text-xs">
            <span className="font-medium text-[var(--sp-muted)]">
              {amountNote || 'Amount to debit after PIN'}
            </span>
            {amount !== null && amount !== undefined && (
              <span className="text-lg font-extrabold tabular-nums text-[var(--sp-primary-ink)]">
                {formatINR(Number(amount))}
              </span>
            )}
          </div>
        ) : null}

        <FailureShakeEffect shakeKey={shakeCount}>
          {error && (
            <div
              role="alert"
              className="mb-3 rounded-xl border px-3 py-2 text-center text-xs font-semibold"
              style={{
                backgroundColor: 'var(--sp-error-soft)',
                borderColor: 'color-mix(in srgb, var(--sp-error) 35%, transparent)',
                color: 'var(--sp-error-ink)',
              }}
            >
              {error}
            </div>
          )}

          {needsPinCreation ? (
            <form onSubmit={handleCreatePin} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold">Create 4-Digit PIN</label>
                <input
                  type={showNewPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  autoFocus
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setError('');
                  }}
                  placeholder="••••"
                  className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 text-center text-lg font-extrabold tracking-[0.5em] text-[var(--sp-text)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Confirm 4-Digit PIN</label>
                <input
                  type={showNewPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setError('');
                  }}
                  placeholder="••••"
                  className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 text-center text-lg font-extrabold tracking-[0.5em] text-[var(--sp-text)]"
                />
              </div>
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowNewPin((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sp-primary-ink)]"
                >
                  {showNewPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showNewPin ? 'Hide PIN' : 'Show PIN'}</span>
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold text-[var(--sp-text)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingPin || newPin.length !== 4 || confirmPin.length !== 4}
                  className="flex-1 rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {creatingPin ? 'Creating PIN...' : 'Create PIN & Continue'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <div className="flex items-center justify-center gap-3">
                {[0, 1, 2, 3].map((idx) => (
                  <input
                    key={idx}
                    ref={inputRefs[idx]}
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={digits[idx]}
                    onChange={(e) => handleBoxChange(idx, e.target.value)}
                    onKeyDown={(e) => handleBoxKeyDown(idx, e)}
                    aria-label={`SmartPay PIN digit ${idx + 1}`}
                    className="sp-input h-12 w-12 rounded-2xl border-2 border-[var(--sp-border)] bg-[var(--sp-surface-muted)] text-center text-xl font-extrabold text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)] focus:bg-[var(--sp-surface)]"
                  />
                ))}
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--sp-primary-ink)] hover:bg-[var(--sp-surface-muted)]"
                >
                  {showPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showPin ? 'Hide PIN' : 'Show PIN'}</span>
                </button>
              </div>

              <div className="sp-glass-summary grid grid-cols-3 gap-2 rounded-2xl p-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => handleKeypadDigit(num)}
                    className="sp-glass-keypad-btn rounded-xl py-2 text-sm font-bold text-[var(--sp-text)]"
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleKeypadClear}
                  className="sp-glass-keypad-btn rounded-xl py-2 text-xs font-bold text-[var(--sp-muted)]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadDigit('0')}
                  className="sp-glass-keypad-btn rounded-xl py-2 text-sm font-bold text-[var(--sp-text)]"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleKeypadBackspace}
                  aria-label="Backspace digit"
                  className="sp-glass-keypad-btn flex items-center justify-center rounded-xl py-2 text-[var(--sp-muted)]"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold text-[var(--sp-text)] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || pinValue.length !== 4}
                  style={{ background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 55%, #14B8A6 100%)' }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white shadow-md hover:brightness-105 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>{submitting ? 'Verifying...' : confirmLabel}</span>
                </button>
              </div>
            </form>
          )}
        </FailureShakeEffect>
      </Card>
    </div>
  );
}
