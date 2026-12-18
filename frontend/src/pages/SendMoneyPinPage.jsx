import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { Lock, ArrowLeft, ShieldCheck, Eye, EyeOff, Delete, KeyRound } from 'lucide-react';
import api from '../services/api';
import { setUser } from '../store/slices/authSlice';
import { fetchWallet } from '../store/slices/walletSlice';
import { Card, CheckoutStage, SkeletonCard } from '../components/common/UI';
import {
  FailureShakeEffect,
  MotionButton,
  StaggerContainer,
  StaggerItem,
} from '../components/common/MotionPrimitives';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';

/**
 * STEP 3 – SMARTPAY TRANSACTION PIN
 * Four separate PIN input boxes, password-masked by default with show/hide toggle,
 * on-screen numeric keypad + hardware keyboard support, loading verification state,
 * and backend POST /api/payments/verify-transaction-pin verification.
 */
export default function SendMoneyPinPage() {
  const [searchParams] = useSearchParams();
  const intentId = searchParams.get('intent');
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);

  const expectedLength = user?.hasTransactionPin
    ? user?.transactionPinLength === 4
      ? 4
      : 6
    : 4;

  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [creatingPin, setCreatingPin] = useState(false);

  const [digits, setDigits] = useState(() => Array(expectedLength).fill(''));
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [shakeCount, setShakeCount] = useState(0);
  const [loadingIntent, setLoadingIntent] = useState(true);
  const [intentData, setIntentData] = useState(null);
  const [verifying, setVerifying] = useState(false);

  const inputRefs = useRef([]);
  useEffect(() => {
    setDigits(Array(expectedLength).fill(''));
  }, [expectedLength]);
  const pinValue = digits.join('');

  useEffect(() => {
    if (!intentId) {
      navigate('/send-money', { replace: true });
      return;
    }

    api
      .get(`/payments/intents/${encodeURIComponent(intentId)}`)
      .then((res) => {
        const intent = res.data.data.intent;
        if (intent.nextStep === 'REVIEW') {
          navigate(`/send-money/review?intent=${encodeURIComponent(intent.id)}`, { replace: true });
        } else if (intent.nextStep === 'TRUST') {
          navigate(`/send-money/trust?intent=${encodeURIComponent(intent.id)}`, { replace: true });
        } else if (intent.nextStep === 'CONFIRM') {
          navigate(`/send-money/confirm?intent=${encodeURIComponent(intent.id)}`, { replace: true });
        } else if (intent.nextStep === 'RESULT' && intent.transactionId) {
          navigate(`/send-money/result/${intent.transactionId}`, { replace: true });
        } else if (intent.workflowStatus !== 'REVIEWED') {
          navigate('/send-money', { replace: true });
          return;
        }
        setIntentData(intent);
      })
      .catch(() => {
        toast.error('Payment session expired or unavailable');
        navigate('/send-money', { replace: true });
      })
      .finally(() => setLoadingIntent(false));
  }, [intentId, navigate]);

  function handleBoxChange(index, rawVal) {
    const clean = rawVal.replace(/\D/g, '');
    setError('');

    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    // Support pasting full PIN
    if (clean.length > 1) {
      const filled = clean.slice(0, expectedLength).split('');
      const next = Array.from({ length: expectedLength }, (_, idx) => filled[idx] || '');
      setDigits(next);
      const targetFocus = Math.min(expectedLength - 1, filled.length - 1);
      inputRefs.current[targetFocus]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean[0];
    setDigits(next);
    if (index < expectedLength - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleBoxKeyDown(index, e) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handleKeypadDigit(digitStr) {
    if (verifying) return;
    setError('');
    const nextEmpty = digits.findIndex((d) => !d);
    if (nextEmpty === -1) return;
    const next = [...digits];
    next[nextEmpty] = digitStr;
    setDigits(next);
    if (nextEmpty < expectedLength - 1) {
      inputRefs.current[nextEmpty + 1]?.focus();
    }
  }

  function handleKeypadBackspace() {
    if (verifying) return;
    setError('');
    for (let i = expectedLength - 1; i >= 0; i -= 1) {
      if (digits[i]) {
        const next = [...digits];
        next[i] = '';
        setDigits(next);
        inputRefs.current[i]?.focus();
        break;
      }
    }
  }

  function handleKeypadClear() {
    if (verifying) return;
    setError('');
    setDigits(Array(expectedLength).fill(''));
    inputRefs.current[0]?.focus();
  }

  async function handleCreatePin(e) {
    e.preventDefault();
    setError('');
    if (!/^(?:\d{4}|\d{6})$/.test(newPin)) {
      setError('Enter a 4-digit numeric PIN.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('PINs do not match. Please re-enter.');
      return;
    }
    setCreatingPin(true);
    try {
      const res = await api.post('/users/transaction-pin', { pin: newPin });
      if (res.data?.data?.user) {
        dispatch(setUser(res.data.data.user));
      }
      toast.success('SmartPay PIN created! Now enter your PIN to authorize payment.');
      setNewPin('');
      setConfirmPin('');
      setDigits(Array(newPin.length).fill(''));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create SmartPay PIN.');
      setShakeCount((c) => c + 1);
    } finally {
      setCreatingPin(false);
    }
  }

  async function handleVerifyPin(e) {
    e.preventDefault();
    setError('');
    if (pinValue.length !== expectedLength || !/^\d+$/.test(pinValue)) {
      setError(`Enter all ${expectedLength} digits of your SmartPay transaction PIN.`);
      setShakeCount((c) => c + 1);
      return;
    }

    unlockPaymentAudio();
    setVerifying(true);
    try {
      const res = await api.post('/payments/verify-transaction-pin', {
        intentId,
        pin: pinValue,
      });
      const { intent, authorizationChallenge } = res.data.data;
      sessionStorage.setItem(`sp_challenge_${intent.id}`, authorizationChallenge);

      if (intent.nextStep === 'TRUST') {
        navigate(`/send-money/trust?intent=${encodeURIComponent(intent.id)}`, { replace: true });
        return;
      }

      if (!intent.requiresTrustVerification && intent.nextStep === 'CONFIRM') {
        try {
          const confirmRes = await api.post(
            `/payments/intents/${encodeURIComponent(intent.id)}/confirm`,
            {
              authorizationChallenge,
              idempotencyKey: intent.intentRef,
            },
            {
              headers: { 'Idempotency-Key': intent.intentRef },
            }
          );
          sessionStorage.removeItem(`sp_challenge_${intent.id}`);
          dispatch(fetchWallet());
          const confirmData = confirmRes.data?.data;
          const txnId = confirmData?.transaction?._id;
          if (txnId) {
            if (!confirmData?.failed && !confirmData?.pending && confirmData?.transaction?.status === 'SUCCESS') {
              playPaymentSuccessSound(`txn:${txnId}`);
              toast.success('Payment debited successfully!');
            }
            navigate(`/send-money/result/${txnId}`, { replace: true, state: { justCompleted: true } });
            return;
          }
        } catch (confirmErr) {
          toast.error(confirmErr.response?.data?.message || 'Unable to auto-complete payment; review confirmation.');
          navigate(`/send-money/confirm?intent=${encodeURIComponent(intent.id)}`, { replace: true });
          return;
        }
      }

      navigate(`/send-money/confirm?intent=${encodeURIComponent(intent.id)}`, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to verify SmartPay transaction PIN.';
      setError(msg);
      setShakeCount((c) => c + 1);
      setDigits(Array(expectedLength).fill(''));
      inputRefs.current[0]?.focus();
    } finally {
      setVerifying(false);
    }
  }

  if (loadingIntent) {
    return (
      <div className="mx-auto max-w-md py-6">
        <SkeletonCard lines={5} />
      </div>
    );
  }

  return (
    <CheckoutStage>
    <StaggerContainer className="space-y-5">
      <StaggerItem>
        <PaymentProgressBar currentStep={3} />
      </StaggerItem>

      <StaggerItem>
        <Card variant="glass" className="mx-auto max-w-md space-y-5" padding="p-4 sm:p-7">
          <div className="flex flex-col items-center text-center">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--sp-primary-soft)', color: 'var(--sp-primary-ink)' }}
            >
              {!user?.hasTransactionPin ? <KeyRound className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
            </div>
            <h1 className="mt-4 text-xl font-extrabold text-[var(--sp-text)]">
              {!user?.hasTransactionPin ? 'Create Your SmartPay PIN' : 'Verify Your Payment'}
            </h1>
            <p className="mt-1.5 text-xs text-[var(--sp-muted)]">
              {!user?.hasTransactionPin
                ? 'Create your personal 4-digit simulated SmartPay PIN before authorizing payments.'
                : `Enter your ${expectedLength}-digit SmartPay transaction PIN to continue.`}
            </p>
          </div>

          <FailureShakeEffect shakeKey={shakeCount}>
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border px-3.5 py-2.5 text-center text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--sp-error-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-error) 35%, transparent)',
                  color: 'var(--sp-error-ink)',
                }}
              >
                {error}
              </div>
            )}

            {!user?.hasTransactionPin ? (
              <form onSubmit={handleCreatePin} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Create 4-Digit Simulated PIN</label>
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
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 text-center text-lg font-extrabold tracking-[0.5em] text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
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
                    className="sp-input w-full rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] py-2.5 text-center text-lg font-extrabold tracking-[0.5em] text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)]"
                  />
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowNewPin((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--sp-primary-ink)' }}
                  >
                    {showNewPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showNewPin ? 'Hide PIN' : 'Show PIN'}</span>
                  </button>
                </div>

                <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[var(--sp-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
                  Simulated SmartPay PIN only (never enter a real bank UPI PIN)
                </p>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => navigate(`/send-money/review?intent=${encodeURIComponent(intentId)}`)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold hover:bg-[var(--sp-surface-muted)]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                  <MotionButton
                    type="submit"
                    disabled={creatingPin || newPin.length !== 4 || confirmPin.length !== 4}
                    className="flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                  >
                    {creatingPin ? 'Creating PIN...' : 'Create PIN & Continue'}
                  </MotionButton>
                </div>
              </form>
            ) : (
            <form onSubmit={handleVerifyPin} className="space-y-5">
              {/* 4 Separate PIN Boxes + Show/Hide Toggle */}
              <div className="space-y-3">
                <div className="flex items-center justify-center gap-1.5 sm:gap-2.5">
                  {Array.from({ length: expectedLength }).map((_, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        inputRefs.current[idx] = el;
                      }}
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={expectedLength}
                      autoFocus={idx === 0}
                      value={digits[idx] || ''}
                      onChange={(e) => handleBoxChange(idx, e.target.value)}
                      onKeyDown={(e) => handleBoxKeyDown(idx, e)}
                      aria-label={`SmartPay PIN digit ${idx + 1}`}
                      className={`sp-input ${
                        expectedLength === 6 ? 'h-11 w-9 sm:h-13 sm:w-11' : 'h-12 w-12 sm:h-13 sm:w-13'
                      } rounded-2xl border-2 border-[var(--sp-border)] bg-[var(--sp-surface-muted)] text-center text-lg font-extrabold text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)] focus:bg-[var(--sp-surface)] sm:text-xl`}
                    />
                  ))}
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold hover:bg-[var(--sp-surface-muted)]"
                    style={{ color: 'var(--sp-primary-ink)' }}
                  >
                    {showPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showPin ? 'Hide PIN' : 'Show PIN'}</span>
                  </button>
                </div>
              </div>

              {/* Numeric Keypad Support */}
              <div className="sp-glass-summary grid grid-cols-3 gap-2 rounded-2xl p-3">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                  <MotionButton
                    key={num}
                    variant="ghost"
                    disabled={verifying}
                    onClick={() => handleKeypadDigit(num)}
                    className="sp-glass-keypad-btn rounded-xl py-2.5 text-sm font-bold text-[var(--sp-text)] disabled:opacity-50"
                  >
                    {num}
                  </MotionButton>
                ))}
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleKeypadClear}
                  className="sp-glass-keypad-btn rounded-xl py-2.5 text-xs font-bold text-[var(--sp-muted)]"
                >
                  Clear
                </button>
                <MotionButton
                  variant="ghost"
                  disabled={verifying}
                  onClick={() => handleKeypadDigit('0')}
                  className="sp-glass-keypad-btn rounded-xl py-2.5 text-sm font-bold text-[var(--sp-text)] disabled:opacity-50"
                >
                  0
                </MotionButton>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleKeypadBackspace}
                  aria-label="Backspace digit"
                  className="sp-glass-keypad-btn flex items-center justify-center rounded-xl py-2.5 text-[var(--sp-muted)]"
                >
                  <Delete className="h-4 w-4" />
                </button>
              </div>

              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[var(--sp-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
                Simulated SmartPay PIN only (never enter a real bank UPI PIN)
              </p>

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => navigate(`/send-money/review?intent=${encodeURIComponent(intentId)}`)}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold hover:bg-[var(--sp-surface-muted)]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <MotionButton
                  type="submit"
                  disabled={verifying || pinValue.length !== expectedLength}
                  className="flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                >
                  {verifying
                    ? intentData?.deviceType === 'MOBILE' && intentData?.contactMatchVerified
                      ? 'Verifying & Debiting...'
                      : 'Verifying PIN...'
                    : intentData?.deviceType === 'MOBILE' && intentData?.contactMatchVerified
                    ? 'Verify PIN & Pay'
                    : 'Verify PIN'}
                </MotionButton>
              </div>
            </form>
            )}
          </FailureShakeEffect>
        </Card>
      </StaggerItem>
    </StaggerContainer>
    </CheckoutStage>
  );
}
