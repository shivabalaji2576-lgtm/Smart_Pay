import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { ShieldCheck, Send, Info } from 'lucide-react';
import api from '../services/api';
import { fetchWallet } from '../store/slices/walletSlice';
import { Card, Badge, CheckoutStage } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import { formatINR } from '../utils/format';
import { playPaymentSuccessSound, unlockPaymentAudio } from '../utils/paymentSound';

/**
 * STEP 5 – FINAL PAYMENT CONFIRMATION
 * Only screen whose Pay button invokes backend payment execution.
 */
export default function SendMoneyConfirmPage() {
  const [searchParams] = useSearchParams();
  const intentId = searchParams.get('intent');
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [intent, setIntent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!intentId) {
      navigate('/send-money', { replace: true });
      return;
    }

    api
      .get(`/payments/intents/${encodeURIComponent(intentId)}`)
      .then((res) => {
        const data = res.data.data.intent;
        if (data.nextStep === 'REVIEW') {
          navigate(`/send-money/review?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'PIN') {
          navigate(`/send-money/pin?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'TRUST') {
          navigate(`/send-money/trust?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'RESULT' && data.transactionId) {
          navigate(`/send-money/result/${data.transactionId}`, { replace: true });
          return;
        }
        if (!['READY_TO_PAY', 'TRUST_REVIEWED'].includes(data.workflowStatus)) {
          navigate('/send-money', { replace: true });
          return;
        }

        const challenge = sessionStorage.getItem(`sp_challenge_${data.id}`);
        if (!challenge) {
          toast.error('Payment authorization session missing. Please re-verify PIN.');
          navigate('/send-money', { replace: true });
          return;
        }
        setIntent(data);
      })
      .catch(() => {
        toast.error('Payment session expired or unavailable');
        navigate('/send-money', { replace: true });
      })
      .finally(() => setLoading(false));
  }, [intentId, navigate]);

  async function handleConfirmAndPay() {
    if (!intent || confirming) return;
    const challenge = sessionStorage.getItem(`sp_challenge_${intent.id}`);
    if (!challenge) {
      toast.error('Authorization challenge missing or expired.');
      navigate('/send-money', { replace: true });
      return;
    }

    unlockPaymentAudio();
    setConfirming(true);
    try {
      const res = await api.post(
        `/payments/intents/${encodeURIComponent(intent.id)}/confirm`,
        {
          authorizationChallenge: challenge,
          idempotencyKey: intent.intentRef,
        },
        {
          headers: { 'Idempotency-Key': intent.intentRef },
        }
      );
      sessionStorage.removeItem(`sp_challenge_${intent.id}`);
      dispatch(fetchWallet());
      const confirmData = res.data?.data;
      const txnId = confirmData?.transaction?._id;
      if (!confirmData?.failed && !confirmData?.pending && confirmData?.transaction?.status === 'SUCCESS' && txnId) {
        playPaymentSuccessSound(`txn:${txnId}`);
      }
      navigate(`/send-money/result/${txnId}`, { replace: true, state: { justCompleted: true } });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Payment execution failed');
    } finally {
      setConfirming(false);
    }
  }

  async function handleCancelPayment() {
    if (intent) {
      await api.post(`/payments/intents/${encodeURIComponent(intent.id)}/cancel`).catch(() => {});
      sessionStorage.removeItem(`sp_challenge_${intent.id}`);
    }
    toast('Payment cancelled');
    navigate('/', { replace: true });
  }

  if (loading || !intent) {
    return (
      <div className="mx-auto max-w-md py-12 text-center text-xs text-[var(--sp-muted)]">
        Loading final payment confirmation...
      </div>
    );
  }

  const authStatusText = intent.requiresTrustVerification
    ? 'PIN & Trust Verified'
    : intent.deviceType === 'MOBILE' && intent.contactMatchVerified
    ? 'PIN Verified (Synced Contact)'
    : 'PIN Verified (Saved Contact)';

  return (
    <CheckoutStage>
      <PaymentProgressBar
        currentStep={5}
        trustSkipped={!intent.requiresTrustVerification}
      />

      <Card variant="glass" className="mx-auto max-w-md space-y-5" padding="p-4 sm:p-7">
        <div className="sp-glass-teal-card relative overflow-hidden rounded-2xl p-4 text-white">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur-xs">
              SmartPay Platinum • 3-D Secure
            </span>
            <span className="text-[11px] font-bold tracking-widest opacity-90">UPI / RAIL</span>
          </div>
          <p className="mt-3 text-3xl font-extrabold tabular-nums">
            {formatINR(intent.amount)}
          </p>
          <div className="mt-2 flex items-center justify-between text-[11px] text-teal-50/90">
            <span>To: <strong className="text-white">{intent.recipientName}</strong></span>
            <span>PIN Verified</span>
          </div>
        </div>

        <div className="sp-glass-summary space-y-3 rounded-2xl p-4 text-xs">
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)]">Recipient Name</span>
            <span className="min-w-0 break-words text-right font-bold text-[var(--sp-text)] dark:text-white">{intent.recipientName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)]">Recipient Identifier</span>
            <span className="min-w-0 break-all text-right font-mono font-semibold">{intent.recipientIdentifier}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--sp-muted)]">Recipient Channel</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                intent.isExternalRecipient
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                  : 'bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)]'
              }`}
            >
              {intent.isExternalRecipient ? 'External Customer (Simulated)' : 'SmartPay Customer'}
            </span>
          </div>
          <div className="flex justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-700">
            <span className="text-[var(--sp-muted)]">Amount</span>
            <span className="text-lg font-extrabold text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
              {formatINR(intent.amount)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[var(--sp-muted)]">Payment Description</span>
            <span className="text-right font-medium">{intent.description || '—'}</span>
          </div>
          <div className="flex flex-col items-start gap-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <span className="shrink-0 text-[var(--sp-muted)]">Authorization Status</span>
            <Badge tone="success">
              <ShieldCheck className="mr-1 h-3 w-3 shrink-0" />
              {authStatusText}
            </Badge>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-[var(--sp-primary-soft)] p-3 text-xs text-[var(--sp-text)] dark:border-indigo-900 dark:bg-[var(--sp-primary-soft)] dark:text-indigo-100">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]" />
          <span>
            Please review your payment details carefully. Once confirmed, this simulated transaction will be processed.
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            disabled={confirming}
            onClick={handleCancelPayment}
            className="rounded-xl border border-slate-200 px-5 py-3 text-xs font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Cancel Payment
          </button>
          <button
            type="button"
            disabled={confirming}
            onClick={handleConfirmAndPay}
            style={{ background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 55%, #14B8A6 100%)' }}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md transition hover:brightness-105 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{confirming ? 'Processing Payment...' : `Confirm & Pay ${formatINR(intent.amount)}`}</span>
          </button>
        </div>
      </Card>
    </CheckoutStage>
  );
}
