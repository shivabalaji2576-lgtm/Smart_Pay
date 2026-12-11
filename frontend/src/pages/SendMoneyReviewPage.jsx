import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, ArrowRight, FileCheck2 } from 'lucide-react';
import api from '../services/api';
import { Card, CheckoutStage } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import { formatINR } from '../utils/format';

/**
 * STEP 2 – PAYMENT REVIEW
 * Displays recipient details, payment amount, description, current balance,
 * estimated balance after payment, and transaction fee.
 * Never executes payment or shows PIN/trust inputs here.
 */
export default function SendMoneyReviewPage() {
  const [searchParams] = useSearchParams();
  const intentId = searchParams.get('intent');
  const navigate = useNavigate();

  const [intent, setIntent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!intentId) {
      navigate('/send-money', { replace: true });
      return;
    }

    api
      .get(`/payments/intents/${encodeURIComponent(intentId)}`)
      .then((res) => {
        const data = res.data.data.intent;
        if (data.nextStep === 'TRUST') {
          navigate(`/send-money/trust?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'CONFIRM') {
          navigate(`/send-money/confirm?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'RESULT' && data.transactionId) {
          navigate(`/send-money/result/${data.transactionId}`, { replace: true });
          return;
        }
        if (!['DRAFT', 'REVIEWED'].includes(data.workflowStatus)) {
          navigate('/send-money', { replace: true });
          return;
        }
        setIntent(data);
      })
      .catch(() => {
        toast.error('Payment draft expired or unavailable');
        navigate('/send-money', { replace: true });
      })
      .finally(() => setLoading(false));
  }, [intentId, navigate]);

  async function handleBackToEdit() {
    if (!intent) {
      navigate('/send-money');
      return;
    }
    try {
      await api.post(`/payments/intents/${encodeURIComponent(intent.id)}/edit`);
    } catch {
      // ignore if already DRAFT
    }
    navigate(`/send-money?edit=${encodeURIComponent(intent.id)}`);
  }

  async function handleConfirmReview() {
    if (!intent || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.post(`/payments/intents/${encodeURIComponent(intent.id)}/review`);
      const updated = res.data.data.intent;
      navigate(`/send-money/pin?intent=${encodeURIComponent(updated.id)}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to confirm payment review');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !intent) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center text-xs text-[var(--sp-muted)]">
        Loading payment summary...
      </div>
    );
  }

  return (
    <CheckoutStage>
      <div>
        <h1 className="text-xl font-extrabold text-[var(--sp-text)]">Review Payment Details</h1>
        <p className="text-xs text-[var(--sp-muted)]">
          Step 2 of Payment — Check recipient and balance details before PIN verification
        </p>
      </div>

      <PaymentProgressBar currentStep={2} />

      <Card variant="glass" className="mx-auto max-w-lg space-y-5" padding="p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)]">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[var(--sp-text)]">
                Payment Summary
              </h2>
              <p className="text-xs text-[var(--sp-muted)]">
                No money has been deducted yet.
              </p>
            </div>
          </div>
          <span className="text-xl font-extrabold tabular-nums text-[var(--sp-primary-ink)]">
            {formatINR(intent.amount)}
          </span>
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
          <div className="flex justify-between gap-2">
            <span className="text-[var(--sp-muted)]">Payment Description</span>
            <span className="text-right font-medium">{intent.description || 'No description'}</span>
          </div>
          {intent.deviceType && intent.deviceType !== 'LEGACY' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--sp-muted)]">Contact Verification</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  intent.deviceType === 'MOBILE' && intent.contactMatchVerified
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                }`}
              >
                {intent.deviceType === 'MOBILE' && intent.contactMatchVerified
                  ? 'Synced Contact Matched (Debits on PIN)'
                  : intent.deviceType === 'DESKTOP'
                  ? 'Desktop — Trust Check Required'
                  : 'Unverified Entry — Trust Check Required'}
              </span>
            </div>
          )}

          <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--sp-muted)]">Payment Amount</span>
              <span className="font-bold text-[var(--sp-text)] dark:text-white">
                {formatINR(intent.amount)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--sp-muted)]">Transaction Fee</span>
              <span className="font-semibold text-[var(--sp-success-ink)]">
                {intent.feeAmount > 0 ? formatINR(intent.feeAmount) : '₹0 (Simulated Fee Waived)'}
              </span>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--sp-muted)]">Current Wallet Balance</span>
              <span className="font-bold">{formatINR(intent.currentWalletBalance)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[var(--sp-muted)]">Estimated Balance After Payment</span>
              <span className="font-extrabold text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
                {formatINR(intent.estimatedBalanceAfter)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            disabled={submitting}
            onClick={handleBackToEdit}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Edit
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirmReview}
            style={{ background: 'linear-gradient(135deg, #0F766E 0%, #0D9488 55%, #14B8A6 100%)' }}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold text-white shadow-md transition hover:brightness-105 disabled:opacity-50"
          >
            <span>{submitting ? 'Proceeding...' : 'Confirm and Continue'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </Card>
    </CheckoutStage>
  );
}
