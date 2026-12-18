import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  AlertTriangle,
  ArrowLeft,
  Delete,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { fetchCurrentUser } from '../store/slices/authSlice';
import { Card, CheckoutStage, SkeletonCard } from '../components/common/UI';
import QrPaymentProgress from '../components/payments/QrPaymentProgress';
import { formatINR } from '../utils/format';
import { getQrChallengeKey, getQrRouteForIntent } from '../utils/qrPaymentFlow';
import { unlockPaymentAudio } from '../utils/paymentSound';

const KEYPAD_NUMS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export default function QrPaymentPinPage() {
  const { paymentIntentId } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);

  const [intent, setIntent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [pinError, setPinError] = useState('');

  // First-time 6-digit PIN setup state if account doesn't have a transaction PIN yet
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [settingPin, setSettingPin] = useState(false);

  const expectedLength = user?.hasTransactionPin
    ? user?.transactionPinLength === 4
      ? 4
      : 6
    : 6;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await api.get(`/payments/intents/${paymentIntentId}`);
        if (!active) return;
        const data = res.data?.data?.intent;
        if (!data) {
          toast.error('QR payment session not found.');
          navigate('/scan-pay', { replace: true });
          return;
        }
        if (data.workflowStatus !== 'PAYMENT_DETAILS_REVIEWED' && data.workflowStatus !== 'REVIEWED') {
          navigate(getQrRouteForIntent(data), { replace: true });
          return;
        }
        setIntent(data);
      } catch (err) {
        if (!active) return;
        toast.error(err.response?.data?.message || 'Unable to load PIN verification.');
        navigate('/scan-pay', { replace: true });
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [paymentIntentId, navigate]);

  const submitPin = useCallback(
    async (enteredPin) => {
      if (verifying) return;
      const clean = String(enteredPin || '').trim();
      if (clean.length !== expectedLength) {
        setPinError(`Please enter all ${expectedLength} digits of your SmartPay Transaction PIN.`);
        return;
      }

      unlockPaymentAudio();
      setVerifying(true);
      setPinError('');
      try {
        const res = await api.post('/payments/verify-transaction-pin', {
          intentId: paymentIntentId,
          pin: clean,
        });
        const { intent: updatedIntent, authorizationChallenge } = res.data?.data || {};
        if (authorizationChallenge) {
          sessionStorage.setItem(getQrChallengeKey(paymentIntentId), authorizationChallenge);
        }
        setPin('');
        if (updatedIntent?.workflowStatus === 'BLOCKED') {
          toast.error('Payment blocked due to mandatory security rules.');
          navigate(`/qr-payment/${paymentIntentId}/confirm`);
          return;
        }
        toast.success('PIN verified. Review and confirm payment.');
        navigate(`/qr-payment/${paymentIntentId}/confirm`);
      } catch (err) {
        const msg = err.response?.data?.message || 'Incorrect SmartPay transaction PIN.';
        setPin('');
        setPinError(msg);
        toast.error(msg);
      } finally {
        setVerifying(false);
      }
    },
    [verifying, expectedLength, paymentIntentId, navigate]
  );

  // Physical keyboard support for masked PIN entry
  useEffect(() => {
    if (!user?.hasTransactionPin || !intent) return;
    function onKeyDown(e) {
      if (verifying) return;
      if (/^\d$/.test(e.key)) {
        setPinError('');
        setPin((prev) => (prev.length < expectedLength ? prev + e.key : prev));
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === 'Enter' && pin.length === expectedLength) {
        e.preventDefault();
        submitPin(pin);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user?.hasTransactionPin, intent, verifying, expectedLength, pin, submitPin]);

  function handleDigitPress(digit) {
    if (verifying) return;
    unlockPaymentAudio();
    setPinError('');
    setPin((prev) => (prev.length < expectedLength ? prev + digit : prev));
  }

  async function handleCreateFirstPin(e) {
    e.preventDefault();
    if (!/^\d{6}$/.test(newPin)) {
      toast.error('Create a 6-digit SmartPay Transaction PIN.');
      return;
    }
    if (newPin !== confirmNewPin) {
      toast.error('PINs do not match.');
      return;
    }
    setSettingPin(true);
    try {
      await api.post('/users/transaction-pin', { pin: newPin });
      await dispatch(fetchCurrentUser());
      setNewPin('');
      setConfirmNewPin('');
      toast.success('6-digit SmartPay Transaction PIN created! Now enter it to continue.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save transaction PIN.');
    } finally {
      setSettingPin(false);
    }
  }

  if (loading) {
    return (
      <CheckoutStage className="mx-auto max-w-md space-y-4">
        <SkeletonCard lines={6} />
      </CheckoutStage>
    );
  }

  if (!intent) return null;

  return (
    <CheckoutStage className="mx-auto max-w-md space-y-4">
      <QrPaymentProgress currentStep={3} />

      <Card variant="glass" animateIn className="space-y-5">
        {/* Payment Header Bar */}
        <div className="sp-glass-teal-card flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-white">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] uppercase tracking-wider text-teal-100">Sending to</p>
            <p className="break-words text-sm font-bold leading-snug">{intent.recipientName}</p>
            <p className="break-all font-mono text-[11px] text-teal-100">
              {intent.recipientIdentifier}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[11px] uppercase tracking-wider text-teal-100">Amount</p>
            <p className="text-lg font-extrabold">{formatINR(intent.totalPayable)}</p>
          </div>
        </div>

        <div className="text-center">
          <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-500/15 text-teal-700 dark:text-teal-300">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-extrabold tracking-tight text-[var(--sp-text)] dark:text-white">
            Enter your SmartPay Transaction PIN
          </h1>
          <p className="mt-1 text-xs text-[var(--sp-muted)] dark:text-slate-300">
            {user?.hasTransactionPin
              ? `Enter your ${expectedLength}-digit simulated transaction PIN`
              : 'Create a 6-digit simulated SmartPay PIN to authorize QR payments'}
          </p>
        </div>

        {!user?.hasTransactionPin ? (
          <form onSubmit={handleCreateFirstPin} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--sp-muted)] dark:text-slate-300">
                New 6-Digit Transaction PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="sp-glass-input w-full rounded-xl px-4 py-2.5 text-center font-mono text-lg tracking-[0.5em] outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-[var(--sp-muted)] dark:text-slate-300">
                Confirm 6-Digit PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmNewPin}
                onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="sp-glass-input w-full rounded-xl px-4 py-2.5 text-center font-mono text-lg tracking-[0.5em] outline-none"
                required
              />
            </div>
            <button
              type="submit"
              disabled={settingPin}
              className="sp-btn-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-50"
            >
              {settingPin ? 'Saving 6-Digit PIN...' : 'Create 6-Digit PIN & Continue'}
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Masked PIN Digit Boxes */}
            <div className="flex items-center justify-center gap-1.5 sm:gap-2.5">
              {Array.from({ length: expectedLength }).map((_, idx) => {
                const char = pin[idx];
                const isActive = pin.length === idx;
                return (
                  <div
                    key={idx}
                    className={`flex ${
                      expectedLength >= 6 ? 'h-11 w-9 sm:h-12 sm:w-10' : 'h-12 w-11 sm:w-12'
                    } items-center justify-center rounded-xl border text-base font-extrabold transition sm:text-lg ${
                      isActive
                        ? 'border-teal-500 bg-white/85 text-slate-900 shadow-sm dark:bg-zinc-800/90 dark:text-white'
                        : char
                        ? 'border-emerald-500/60 bg-emerald-50/70 text-slate-900 dark:bg-emerald-950/40 dark:text-white'
                        : 'border-white/50 bg-white/40 text-[var(--sp-muted)] dark:border-white/15 dark:bg-white/5'
                    }`}
                  >
                    {char ? (showPin ? char : '•') : ''}
                  </div>
                );
              })}
              <button
                type="button"
                aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                onClick={() => setShowPin((s) => !s)}
                className="ml-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/40 bg-white/40 text-[var(--sp-muted)] transition hover:brightness-105 dark:border-white/15 dark:bg-white/5 sm:ml-1"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {pinError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {pinError}
              </div>
            )}

            {/* Numeric Keypad */}
            <div className="sp-glass-summary grid grid-cols-3 gap-2 rounded-2xl p-3">
              {KEYPAD_NUMS.map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={verifying || pin.length >= expectedLength}
                  onClick={() => handleDigitPress(num)}
                  className="sp-glass-keypad-btn rounded-xl py-3 text-base font-bold text-[var(--sp-text)] disabled:opacity-50"
                >
                  {num}
                </button>
              ))}
              <button
                type="button"
                disabled={verifying}
                onClick={() => {
                  setPin('');
                  setPinError('');
                }}
                className="sp-glass-keypad-btn rounded-xl py-3 text-xs font-bold text-[var(--sp-muted)]"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={verifying || pin.length >= expectedLength}
                onClick={() => handleDigitPress('0')}
                className="sp-glass-keypad-btn rounded-xl py-3 text-base font-bold text-[var(--sp-text)] disabled:opacity-50"
              >
                0
              </button>
              <button
                type="button"
                aria-label="Backspace"
                disabled={verifying || pin.length === 0}
                onClick={() => setPin((prev) => prev.slice(0, -1))}
                className="sp-glass-keypad-btn flex items-center justify-center rounded-xl py-3 text-[var(--sp-muted)] disabled:opacity-40"
              >
                <Delete className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--sp-muted)] dark:text-slate-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              PIN is verified via Argon2 backend hash and never stored in browser storage.
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => navigate(`/qr-payment/${paymentIntentId}`)}
                disabled={verifying}
                className="sp-btn-secondary flex items-center justify-center gap-1.5 rounded-xl px-4 py-3 text-xs font-bold"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                disabled={verifying || pin.length !== expectedLength}
                onClick={() => submitPin(pin)}
                className="sp-btn-primary flex-1 rounded-xl py-3 text-sm font-bold shadow-md disabled:opacity-50"
              >
                {verifying ? 'Verifying PIN...' : 'Verify PIN & Continue'}
              </button>
            </div>
          </div>
        )}
      </Card>
    </CheckoutStage>
  );
}
