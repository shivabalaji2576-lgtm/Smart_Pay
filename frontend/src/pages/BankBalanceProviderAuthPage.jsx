import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Delete,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  ServerCrash,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import api from '../services/api';
import { setUser } from '../store/slices/authSlice';
import { Card, Badge, SkeletonCard } from '../components/common/UI';
import {
  FailureShakeEffect,
  MotionButton,
  StaggerContainer,
  StaggerItem,
} from '../components/common/MotionPrimitives';

/**
 * Simulated UPI / Balance PIN Authentication Screen.
 * - If user has not yet created their 4-digit SmartPay sandbox PIN, displays Create PIN first.
 * - Once created, displays a PhonePe-style 4-box PIN keypad screen to verify and reveal balance.
 * - Never collects or accepts a user's real banking UPI PIN.
 */
export default function BankBalanceProviderAuthPage() {
  const { enquiryId } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);

  const [enquiry, setEnquiry] = useState(null);
  const [loading, setLoading] = useState(true);

  // Create-PIN states (when !user?.hasTransactionPin)
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [creatingPin, setCreatingPin] = useState(false);

  // Verify-PIN states (when user?.hasTransactionPin)
  const [digits, setDigits] = useState(['', '', '', '']);
  const [showPin, setShowPin] = useState(false);
  const [pinError, setPinError] = useState('');
  const [shakeCount, setShakeCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');

  const inputRefs = [useRef(null), useRef(null), useRef(null), useRef(null)];
  const pinValue = digits.join('');

  useEffect(() => {
    const token = sessionStorage.getItem(`sp_bal_token_${enquiryId}`);
    Promise.all([
      api.get('/auth/me'),
      api.get(`/bank-balance/enquiries/${encodeURIComponent(enquiryId)}`),
    ])
      .then(([meRes, enqRes]) => {
        if (meRes.data?.data?.user) {
          dispatch(setUser(meRes.data.data.user));
        }
        const data = enqRes.data.data.enquiry;
        if (data.status !== 'AWAITING_PROVIDER_AUTH') {
          navigate(`/bank-balance/result/${enquiryId}`, { replace: true });
          return;
        }
        if (!token) {
          toast.error('Balance enquiry session expired. Please initiate again.');
          navigate('/bank-balance', { replace: true });
          return;
        }
        setEnquiry(data);
      })
      .catch(() => {
        toast.error('Balance enquiry session unavailable');
        navigate('/bank-balance', { replace: true });
      })
      .finally(() => setLoading(false));
  }, [enquiryId, navigate, dispatch]);

  async function handleCreatePin(e) {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4}$/.test(newPin)) {
      setPinError('Enter a 4-digit numeric PIN.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('PINs do not match. Please re-enter.');
      return;
    }

    setCreatingPin(true);
    try {
      const res = await api.post('/users/transaction-pin', { pin: newPin });
      if (res.data?.data?.user) {
        dispatch(setUser(res.data.data.user));
      }
      toast.success('4-digit SmartPay PIN created! Now enter your PIN to check balance.');
      setNewPin('');
      setConfirmPin('');
      setDigits(['', '', '', '']);
    } catch (err) {
      setPinError(err.response?.data?.message || 'Unable to create SmartPay PIN.');
    } finally {
      setCreatingPin(false);
    }
  }

  function handleBoxChange(index, rawVal) {
    const clean = rawVal.replace(/\D/g, '');
    setPinError('');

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
    setPinError('');
    const nextEmpty = digits.findIndex((d) => !d);
    if (nextEmpty === -1) return;
    const next = [...digits];
    next[nextEmpty] = numStr;
    setDigits(next);
    if (nextEmpty < 3) inputRefs[nextEmpty + 1]?.current?.focus();
  }

  function handleKeypadBackspace() {
    if (submitting) return;
    setPinError('');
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
    setPinError('');
    setDigits(['', '', '', '']);
    inputRefs[0]?.current?.focus();
  }

  async function handleVerifySimulatedPin(e) {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4}$/.test(pinValue)) {
      setPinError('Please enter all 4 digits of your SmartPay sandbox PIN.');
      setShakeCount((c) => c + 1);
      return;
    }

    const token = sessionStorage.getItem(`sp_bal_token_${enquiryId}`);
    if (!token) {
      toast.error('Session expired. Please retry.');
      navigate('/bank-balance', { replace: true });
      return;
    }

    setSubmitting(true);
    setLoadingLabel('Verifying SmartPay PIN & Fetching Balance...');
    try {
      await api.post(`/bank-balance/enquiries/${encodeURIComponent(enquiryId)}/verify-simulated-pin`, {
        providerSessionToken: token,
        simulatedSmartPayPin: pinValue,
      });
      sessionStorage.removeItem(`sp_bal_token_${enquiryId}`);
      navigate(`/bank-balance/result/${enquiryId}`, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.message || 'PIN verification failed.';
      setPinError(msg);
      setShakeCount((c) => c + 1);
      setDigits(['', '', '', '']);
      setLoadingLabel('');
      setSubmitting(false);
      setTimeout(() => inputRefs[0]?.current?.focus(), 50);
    }
  }

  async function triggerOutcome(outcome, label) {
    if (submitting) return;
    const token = sessionStorage.getItem(`sp_bal_token_${enquiryId}`);
    if (!token) {
      navigate('/bank-balance', { replace: true });
      return;
    }

    setSubmitting(true);
    setLoadingLabel(label);
    try {
      await api.post(`/bank-balance/enquiries/${encodeURIComponent(enquiryId)}/provider-complete`, {
        providerSessionToken: token,
        simulatedOutcome: outcome,
      });
      sessionStorage.removeItem(`sp_bal_token_${enquiryId}`);
      navigate(`/bank-balance/result/${enquiryId}`, { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gateway request failed');
      setSubmitting(false);
      setLoadingLabel('');
    }
  }

  if (loading || !enquiry) {
    return (
      <div className="mx-auto max-w-md py-6">
        <SkeletonCard lines={5} />
      </div>
    );
  }

  if (loadingLabel) {
    return (
      <div className="mx-auto max-w-md py-10">
        <Card className="flex flex-col items-center space-y-4 text-center" padding="p-8" animateIn>
          <Loader2 className="h-10 w-10 animate-spin" style={{ color: 'var(--sp-primary-ink)' }} />
          <h1 className="text-lg font-extrabold text-[var(--sp-text)]">
            {loadingLabel}
          </h1>
          <p className="text-xs text-[var(--sp-muted)]">
            Checking {enquiry.bankName} ({enquiry.maskedAccountNumber})...
          </p>
        </Card>
      </div>
    );
  }

  const needsPinCreation = !user?.hasTransactionPin;

  return (
    <StaggerContainer className="mx-auto max-w-md py-4">
      <StaggerItem>
        <Card
          className="space-y-5 border-2"
          padding="p-4 sm:p-6"
        >
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--sp-border)] pb-3">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
                style={{ background: 'var(--sp-btn-gradient)' }}
              >
                {needsPinCreation ? <KeyRound className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              </div>
              <div>
                <h1 className="text-sm font-extrabold text-[var(--sp-text)]">
                  {needsPinCreation ? 'Create Simulated SmartPay PIN' : 'Enter Simulated SmartPay PIN'}
                </h1>
                <p className="text-[11px] text-[var(--sp-muted)]">
                  {enquiry.bankName} • {enquiry.maskedAccountNumber}
                </p>
              </div>
            </div>
            <Badge tone="warning">DEMO MODE</Badge>
          </div>

          {/* Account Pill */}
          <div className="flex items-center gap-3 rounded-xl bg-[var(--sp-surface-muted)] p-3 text-xs">
            <Landmark className="h-4 w-4 shrink-0" style={{ color: 'var(--sp-accent-ink)' }} />
            <div className="min-w-0 flex-1">
              <p className="font-bold">{enquiry.bankName}</p>
              <p className="font-mono text-[var(--sp-muted)]">
                A/C {enquiry.maskedAccountNumber} • {enquiry.ifscCode}
              </p>
            </div>
          </div>

          {/* Real Bank PIN Disclaimer */}
          <div
            className="flex items-start gap-2 rounded-xl border p-3 text-[11px] text-[var(--sp-text)]"
            style={{
              backgroundColor: 'var(--sp-warning-soft)',
              borderColor: 'color-mix(in srgb, var(--sp-warning) 40%, transparent)',
            }}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--sp-warning-ink)' }} />
            <span>
              <strong>Simulated Sandbox PIN Only:</strong> Never enter your real bank UPI PIN.{' '}
              {needsPinCreation
                ? 'Create a 4-digit SmartPay sandbox PIN first, then enter it to view your simulated balance.'
                : 'Enter the 4-digit SmartPay sandbox PIN you created.'}
            </span>
          </div>

          <FailureShakeEffect shakeKey={shakeCount}>
            {pinError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border px-3 py-2 text-center text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--sp-error-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-error) 35%, transparent)',
                  color: 'var(--sp-error-ink)',
                }}
              >
                {pinError}
              </div>
            )}

            {needsPinCreation ? (
              /* Step A: Create Simulated SmartPay PIN when user has none */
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
                      setPinError('');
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
                      setPinError('');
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

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate('/bank-balance')}
                    className="flex items-center justify-center gap-1 rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                  <MotionButton
                    type="submit"
                    disabled={creatingPin || newPin.length !== 4 || confirmPin.length !== 4}
                    className="flex-1 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                  >
                    {creatingPin ? 'Creating PIN...' : 'Create Simulated PIN & Continue'}
                  </MotionButton>
                </div>
              </form>
            ) : (
              /* Step B: Enter 4-Digit Simulated SmartPay PIN */
              <form onSubmit={handleVerifySimulatedPin} className="space-y-4">
                <div className="flex items-center justify-center gap-2 sm:gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <input
                      key={idx}
                      ref={inputRefs[idx]}
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={4}
                      autoFocus={idx === 0}
                      value={digits[idx]}
                      onChange={(e) => handleBoxChange(idx, e.target.value)}
                      onKeyDown={(e) => handleBoxKeyDown(idx, e)}
                      aria-label={`Simulated balance PIN digit ${idx + 1}`}
                      className="sp-input h-12 w-11 rounded-2xl border-2 border-[var(--sp-border)] bg-[var(--sp-surface-muted)] text-center text-xl font-extrabold text-[var(--sp-text)] outline-none focus:border-[var(--sp-primary)] focus:bg-[var(--sp-surface)] sm:h-13 sm:w-12"
                    />
                  ))}
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-[var(--sp-surface-muted)]"
                    style={{ color: 'var(--sp-primary-ink)' }}
                  >
                    {showPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{showPin ? 'Hide PIN' : 'Show PIN'}</span>
                  </button>
                </div>

                {/* Numeric Keypad */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-3">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
                    <MotionButton
                      key={num}
                      variant="ghost"
                      onClick={() => handleKeypadDigit(num)}
                      className="rounded-xl bg-[var(--sp-surface)] py-2 text-sm font-bold text-[var(--sp-text)] shadow-xs hover:bg-[var(--sp-primary-soft)]"
                    >
                      {num}
                    </MotionButton>
                  ))}
                  <button
                    type="button"
                    onClick={handleKeypadClear}
                    className="rounded-xl bg-[var(--sp-surface)] py-2 text-xs font-bold text-[var(--sp-muted)] shadow-xs"
                  >
                    Clear
                  </button>
                  <MotionButton
                    variant="ghost"
                    onClick={() => handleKeypadDigit('0')}
                    className="rounded-xl bg-[var(--sp-surface)] py-2 text-sm font-bold text-[var(--sp-text)] shadow-xs hover:bg-[var(--sp-primary-soft)]"
                  >
                    0
                  </MotionButton>
                  <button
                    type="button"
                    onClick={handleKeypadBackspace}
                    aria-label="Backspace digit"
                    className="flex items-center justify-center rounded-xl bg-[var(--sp-surface)] py-2 text-[var(--sp-muted)] shadow-xs"
                  >
                    <Delete className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => triggerOutcome('CANCELLED', 'Cancelling enquiry...')}
                    className="flex items-center justify-center gap-1 rounded-xl border border-[var(--sp-border)] px-4 py-2.5 text-xs font-bold text-[var(--sp-text)]"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                  <MotionButton
                    type="submit"
                    disabled={submitting || pinValue.length !== 4}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Verify PIN & Check Balance</span>
                  </MotionButton>
                </div>

                <div className="flex items-center justify-center gap-3 border-t border-[var(--sp-border)] pt-2.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => triggerOutcome('TIMEOUT', 'Simulating provider timeout...')}
                    className="inline-flex items-center gap-1 font-medium hover:underline"
                    style={{ color: 'var(--sp-warning-ink)' }}
                  >
                    <Clock className="h-3 w-3" /> Test Timeout
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerOutcome('BANK_ERROR', 'Simulating bank switch error...')}
                    className="inline-flex items-center gap-1 font-medium hover:underline"
                    style={{ color: 'var(--sp-error-ink)' }}
                  >
                    <ServerCrash className="h-3 w-3" /> Test Bank Error
                  </button>
                </div>
              </form>
            )}
          </FailureShakeEffect>
        </Card>
      </StaggerItem>
    </StaggerContainer>
  );
}
