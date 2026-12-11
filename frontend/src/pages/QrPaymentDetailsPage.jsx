import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  Lock,
  QrCode,
  Send,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { Badge, Card, CheckoutStage, SkeletonCard } from '../components/common/UI';
import QrPaymentProgress from '../components/payments/QrPaymentProgress';
import { formatINR } from '../utils/format';
import { getQrRouteForIntent, resolveQrMethodLabel } from '../utils/qrPaymentFlow';

const QUICK_AMOUNTS = [100, 200, 500, 1000, 2000];

export default function QrPaymentDetailsPage() {
  const { paymentIntentId } = useParams();
  const navigate = useNavigate();

  const [intent, setIntent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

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
          ![
            'QR_SCANNED',
            'PAYMENT_INTENT_CREATED',
            'PAYMENT_DETAILS_REVIEWED',
            'DRAFT',
          ].includes(data.workflowStatus)
        ) {
          navigate(getQrRouteForIntent(data), { replace: true });
          return;
        }
        setIntent(data);
        const initialAmt = data.qrMetadata?.am || (data.amount > 0 ? data.amount : '');
        setAmount(initialAmt ? String(initialAmt) : '');
        setNote(data.description || data.qrMetadata?.tn || '');
      } catch (err) {
        if (!active) return;
        toast.error(err.response?.data?.message || 'Unable to load payment details.');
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

  const isFixedAmount = Boolean(intent?.qrMetadata?.isFixedAmount && intent?.qrMetadata?.am > 0);
  const numericAmount = Number(amount || 0);
  const insufficientBalance =
    Number.isFinite(numericAmount) &&
    numericAmount > 0 &&
    intent &&
    numericAmount > Number(intent.currentWalletBalance || 0);

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');

    const finalAmount = isFixedAmount ? Number(intent.qrMetadata.am) : Number(amount);
    if (!Number.isFinite(finalAmount) || finalAmount < 1 || finalAmount > 100000) {
      const msg = 'Enter a valid amount between ₹1 and ₹1,00,000.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    if (finalAmount > Number(intent.currentWalletBalance || 0)) {
      const msg = 'Insufficient simulated wallet balance for this payment.';
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    try {
      await api.post(`/payments/intents/${paymentIntentId}/qr-details`, {
        amount: finalAmount,
        note: note.trim(),
      });
      toast.success('Details confirmed. Enter your SmartPay Transaction PIN.');
      navigate(`/qr-payment/${paymentIntentId}/pin`);
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to save payment details.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    setCancelling(true);
    try {
      await api.post(`/payments/intents/${paymentIntentId}/cancel`);
    } catch {
      // ignore cancel errors and return cleanly
    } finally {
      setCancelling(false);
      navigate('/scan-pay');
    }
  }

  if (loading) {
    return (
      <CheckoutStage className="mx-auto max-w-xl space-y-4">
        <SkeletonCard lines={6} />
      </CheckoutStage>
    );
  }

  if (!intent) return null;

  const qrMeta = intent.qrMetadata || {};
  const initials = (intent.recipientName || 'U').slice(0, 2).toUpperCase();

  return (
    <CheckoutStage className="mx-auto max-w-xl space-y-4">
      <QrPaymentProgress currentStep={2} />

      <Card variant="glass" animateIn className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-[var(--sp-text)] dark:text-white">
              QR Payment Details
            </h1>
            <p className="text-xs text-[var(--sp-muted)] dark:text-slate-300">
              {qrMeta.schemeLabel || 'Payment QR Verified'}
            </p>
          </div>
          <span className="sp-glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold">
            <QrCode className="h-3.5 w-3.5" /> Simulated UPI
          </span>
        </div>

        {/* Recipient Summary Card */}
        <div className="sp-glass-teal-card relative overflow-hidden rounded-2xl p-4 text-white">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-base font-extrabold text-white backdrop-blur-sm">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wider text-teal-100/90">Paying to</p>
                <p className="break-words text-base font-extrabold leading-snug text-white">
                  {intent.recipientName}
                </p>
                <p className="break-all font-mono text-xs text-teal-100">
                  {qrMeta.pa || intent.recipientIdentifier}
                </p>
              </div>
            </div>
            <div className="self-start sm:shrink-0">
              {intent.isVerifiedMerchant ? (
                <Badge tone="success">Verified Merchant</Badge>
              ) : intent.isExternalRecipient ? (
                <Badge tone="success">Verified Bank / UPI QR</Badge>
              ) : (
                <Badge tone="indigo">Verified SmartPay QR</Badge>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2 border-t border-white/15 pt-3 text-[11px] text-teal-50">
            {qrMeta.merchantName && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5">
                <Building2 className="h-3 w-3" /> {qrMeta.merchantName}
              </span>
            )}
            {qrMeta.tr && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 font-mono">
                Ref: {qrMeta.tr}
              </span>
            )}
            {qrMeta.mc && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 font-mono">
                MCC: {qrMeta.mc}
              </span>
            )}
          </div>
        </div>

        {intent.isExternalRecipient && (
          <div className="rounded-xl border border-amber-400/35 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-950/35 dark:text-amber-200">
            <p className="flex items-center gap-1.5 font-bold">
              <ShieldCheck className="h-4 w-4 shrink-0" /> Simulated External UPI Payment Notice
            </p>
            <p className="mt-0.5 leading-relaxed opacity-90">
              Recipient is an external UPI / merchant handle. Only your SmartPay simulated wallet will be debited — no real bank funds move.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Amount Input */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="qr-pay-amount"
                className="text-xs font-bold uppercase tracking-wider text-[var(--sp-muted)] dark:text-slate-300"
              >
                Amount ({qrMeta.cu || 'INR'})
              </label>
              {isFixedAmount && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  <Lock className="h-3 w-3" /> Fixed by QR
                </span>
              )}
            </div>

            <div className="sp-glass-summary relative flex items-center rounded-2xl px-4 py-3">
              <span className="mr-2 text-2xl font-extrabold text-[var(--sp-text)] dark:text-white">
                ₹
              </span>
              <input
                id="qr-pay-amount"
                type="number"
                min="1"
                max="100000"
                step="0.01"
                required
                readOnly={isFixedAmount}
                disabled={isFixedAmount}
                value={amount}
                onChange={(e) => {
                  setErrorMsg('');
                  setAmount(e.target.value);
                }}
                placeholder="0.00"
                className="w-full bg-transparent text-2xl font-extrabold text-[var(--sp-text)] outline-none placeholder:text-[var(--sp-muted)]/50 disabled:cursor-not-allowed dark:text-white"
              />
            </div>

            {!isFixedAmount && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {QUICK_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setAmount(String(preset));
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                      Number(amount) === preset
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'sp-glass-pill text-[var(--sp-text)] hover:brightness-105'
                    }`}
                  >
                    +₹{preset.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Wallet Balance & Payment Method */}
          <div className="sp-glass-summary flex flex-col gap-1.5 rounded-2xl px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-center gap-1.5 text-[var(--sp-muted)] dark:text-slate-300">
              <Wallet className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              Available SmartPay Balance:
              <strong className="text-[var(--sp-text)] dark:text-white">
                {formatINR(intent.currentWalletBalance)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
              <BadgeCheck className="h-3.5 w-3.5" /> {resolveQrMethodLabel(intent)}
            </span>
          </div>

          {insufficientBalance && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Insufficient SmartPay balance ({formatINR(intent.currentWalletBalance)} available).
            </div>
          )}

          {/* Transaction Note */}
          <div>
            <label
              htmlFor="qr-pay-note"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[var(--sp-muted)] dark:text-slate-300"
            >
              Payment Note (Optional)
            </label>
            <input
              id="qr-pay-note"
              type="text"
              maxLength={250}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Tea, Dinner bill, Groceries"
              className="sp-glass-input w-full rounded-2xl px-4 py-2.5 text-sm outline-none"
            />
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/12 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row">
            <button
              type="button"
              onClick={handleCancel}
              disabled={cancelling || submitting}
              className="sp-btn-secondary flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold disabled:opacity-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !amount || Number(amount) < 1 || insufficientBalance}
              className="sp-btn-primary flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold shadow-md disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Proceeding to PIN...' : 'Send Money'}
            </button>
          </div>
        </form>
      </Card>
    </CheckoutStage>
  );
}
