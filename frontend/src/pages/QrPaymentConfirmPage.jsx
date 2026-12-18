import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { fetchCurrentUser } from '../store/slices/authSlice';
import { Badge, Card, CheckoutStage, SkeletonCard } from '../components/common/UI';
import QrPaymentProgress from '../components/payments/QrPaymentProgress';
import { formatINR } from '../utils/format';
import {
  getQrChallengeKey,
  getQrRouteForIntent,
  resolveQrMethodLabel,
} from '../utils/qrPaymentFlow';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';

export default function QrPaymentConfirmPage() {
  const { paymentIntentId } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [intent, setIntent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const submitLockRef = useRef(false);

  const challenge = sessionStorage.getItem(getQrChallengeKey(paymentIntentId)) || '';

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
        if (
          !['READY_TO_CONFIRM', 'READY_TO_PAY', 'BLOCKED'].includes(data.workflowStatus)
        ) {
          navigate(getQrRouteForIntent(data), { replace: true });
          return;
        }
        setIntent(data);
      } catch (err) {
        if (!active) return;
        toast.error(err.response?.data?.message || 'Unable to load payment confirmation.');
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

  async function handleConfirmAndPay() {
    if (submitLockRef.current || submitting) return;
    if (!intent) return;
    if (intent.workflowStatus === 'BLOCKED' || intent.mandatoryBlocked) {
      toast.error('This recipient is blocked by SmartPay Fraud Shield.');
      return;
    }
    if (!challenge) {
      const msg = 'Authorization token missing for this browser session. Please cancel and scan again.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }
    if (Number(intent.currentWalletBalance || 0) < Number(intent.totalPayable || 0)) {
      const msg = 'Insufficient simulated wallet balance.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    unlockPaymentAudio();
    submitLockRef.current = true;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const idempotencyKey = intent.intentRef;
      const res = await api.post(
        `/payments/intents/${paymentIntentId}/confirm`,
        {
          authorizationChallenge: challenge,
          idempotencyKey,
        },
        {
          headers: { 'Idempotency-Key': idempotencyKey },
        }
      );

      sessionStorage.removeItem(getQrChallengeKey(paymentIntentId));
      await dispatch(fetchCurrentUser());
      const confirmData = res.data?.data || {};
      const succeeded =
        !confirmData.failed &&
        !confirmData.pending &&
        (confirmData.transaction?.status === 'SUCCESS' || confirmData.intent?.workflowStatus === 'SUCCESS');
      if (succeeded) {
        playPaymentSuccessSound(`qr:${paymentIntentId}`);
      }
      navigate(`/qr-payment/${paymentIntentId}/result`, {
        state: { ...confirmData, justCompleted: succeeded },
        replace: true,
      });
    } catch (err) {
      const msg = err.response?.data?.message || 'Payment execution failed.';
      setErrorMsg(msg);
      toast.error(msg);
      // If already completed concurrently, recover state cleanly
      if (err.response?.data?.code === 'CHALLENGE_CONSUMED') {
        try {
          const check = await api.get(`/payments/intents/${paymentIntentId}`);
          const latest = check.data?.data?.intent;
          if (latest && ['SUCCESS', 'FAILED', 'PENDING'].includes(latest.workflowStatus)) {
            if (latest.workflowStatus === 'SUCCESS') {
              playPaymentSuccessSound(`qr:${paymentIntentId}`);
            }
            navigate(`/qr-payment/${paymentIntentId}/result`, {
              state: { intent: latest, justCompleted: latest.workflowStatus === 'SUCCESS' },
              replace: true,
            });
            return;
          }
        } catch {
          // ignore
        }
      }
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    try {
      await api.post(`/payments/intents/${paymentIntentId}/cancel`);
    } catch {
      // ignore cancel errors
    }
    sessionStorage.removeItem(getQrChallengeKey(paymentIntentId));
    navigate('/scan-pay');
  }

  if (loading) {
    return (
      <CheckoutStage className="mx-auto max-w-xl space-y-4">
        <SkeletonCard lines={6} />
      </CheckoutStage>
    );
  }

  if (!intent) return null;

  const isBlocked = intent.workflowStatus === 'BLOCKED' || intent.mandatoryBlocked;
  const insufficientBalance =
    Number(intent.currentWalletBalance || 0) < Number(intent.totalPayable || 0);
  const qrMeta = intent.qrMetadata || {};

  return (
    <CheckoutStage className="mx-auto max-w-xl space-y-4">
      <QrPaymentProgress currentStep={4} />

      <Card variant="glass" animateIn className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-[var(--sp-text)] dark:text-white">
              Confirm & Pay
            </h1>
            <p className="text-xs text-[var(--sp-muted)] dark:text-slate-300">
              Final authorization summary before simulated wallet debit
            </p>
          </div>
          <span className="sp-glass-emerald-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold">
            <ShieldCheck className="h-3.5 w-3.5" /> PIN Verified
          </span>
        </div>

        {/* Highlight Amount Card */}
        <div className="sp-glass-teal-card rounded-2xl p-4 sm:p-5 text-white">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-teal-100/90">Total Payable</p>
              <p className="mt-0.5 text-3xl font-extrabold tracking-tight">
                {formatINR(intent.totalPayable)}
              </p>
            </div>
            <div className="min-w-0 text-left sm:text-right">
              <p className="text-[11px] uppercase tracking-wider text-teal-100/90">To Recipient</p>
              <p className="break-words text-base font-extrabold leading-snug">{intent.recipientName}</p>
              <p className="break-all font-mono text-xs text-teal-100">{intent.recipientIdentifier}</p>
            </div>
          </div>
        </div>

        {/* Detailed Breakdown */}
        <div className="sp-glass-summary space-y-2.5 rounded-2xl p-4 text-xs">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Payment Method</span>
            <span className="inline-flex items-center gap-1 font-bold text-[var(--sp-text)] dark:text-white">
              <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span>{resolveQrMethodLabel(intent)}</span>
            </span>
          </div>
          {qrMeta.tr && (
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">QR Reference</span>
              <span className="min-w-0 break-all text-right font-mono font-semibold text-[var(--sp-text)] dark:text-white">
                {qrMeta.tr}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Payment Reference</span>
            <span className="min-w-0 break-all text-right font-mono font-semibold text-[var(--sp-text)] dark:text-white">
              {intent.intentRef}
            </span>
          </div>
          {intent.description && (
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Note</span>
              <span className="min-w-0 break-words text-right font-semibold text-[var(--sp-text)] dark:text-white">
                {intent.description}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--sp-border)] pt-2">
            <span className="flex shrink-0 items-center gap-1 text-[var(--sp-muted)] dark:text-slate-300">
              <Wallet className="h-3.5 w-3.5" /> Wallet Balance
            </span>
            <span className="font-semibold text-[var(--sp-text)] dark:text-white">
              {formatINR(intent.currentWalletBalance)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Balance After Pay</span>
            <span className="font-extrabold text-teal-700 dark:text-teal-300">
              {formatINR(intent.estimatedBalanceAfter)}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 text-[11px] text-[var(--sp-text)] dark:text-slate-200 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>Educational Simulation Only — Real bank accounts are never debited.</span>
          </span>
          <Badge tone={intent.isVerifiedMerchant ? 'success' : 'neutral'}>
            {intent.isVerifiedMerchant ? 'Verified Merchant' : intent.isExternalRecipient ? 'Simulated External UPI' : 'SmartPay Internal'}
          </Badge>
        </div>

        {isBlocked && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/12 p-3.5 text-xs text-rose-700 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Payment Blocked by Fraud Shield</p>
              <p className="mt-0.5 opacity-90">
                {intent.riskExplanation ||
                  'This destination is flagged under mandatory high-risk security rules and cannot be paid.'}
              </p>
            </div>
          </div>
        )}

        {!challenge && !isBlocked && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/12 p-3.5 text-xs text-amber-800 dark:text-amber-200">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Authorization Session Missing in This Tab</p>
              <p className="mt-0.5 opacity-90">
                Please cancel and re-scan the QR to issue a fresh single-use PIN authorization token.
              </p>
            </div>
          </div>
        )}

        {insufficientBalance && !isBlocked && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Insufficient simulated wallet balance ({formatINR(intent.currentWalletBalance)} available).
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row">
          <button
            type="button"
            onClick={handleCancel}
            disabled={submitting}
            className="sp-btn-secondary rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-50"
          >
            Cancel Payment
          </button>
          <button
            type="button"
            onClick={handleConfirmAndPay}
            disabled={submitting || isBlocked || !challenge || insufficientBalance}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              background: 'linear-gradient(135deg, #0F766E 0%, #10B981 100%)',
            }}
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting ? 'Processing Payment...' : 'Confirm & Pay'}
          </button>
        </div>
      </Card>
    </CheckoutStage>
  );
}
