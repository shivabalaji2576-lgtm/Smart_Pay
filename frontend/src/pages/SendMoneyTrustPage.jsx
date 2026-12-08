import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { AlertTriangle, ShieldAlert, ArrowRight, Home, XCircle } from 'lucide-react';
import api from '../services/api';
import { Card, Badge, CheckoutStage } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import { formatINR } from '../utils/format';

/**
 * STEP 4 – UNKNOWN RECIPIENT TRUST VERIFICATION
 * Appears ONLY when recipient is unknown or flagged after PIN verification.
 * Handles I Trust, I Don't Know (extra warning + required confirmation),
 * I Do Not Trust (stops workflow & shows cancellation warning),
 * and enforces unbypassable mandatory high-risk blocks.
 */
export default function SendMoneyTrustPage() {
  const [searchParams] = useSearchParams();
  const intentId = searchParams.get('intent');
  const navigate = useNavigate();

  const [intent, setIntent] = useState(null);
  const [trustSelection, setTrustSelection] = useState('I_DO_NOT_KNOW');
  const [cautionAcknowledged, setCautionAcknowledged] = useState(false);
  const [cancelledWarning, setCancelledWarning] = useState(false);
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
        if (data.nextStep === 'REVIEW') {
          navigate(`/send-money/review?intent=${encodeURIComponent(data.id)}`, { replace: true });
          return;
        }
        if (data.nextStep === 'PIN') {
          navigate(`/send-money/pin?intent=${encodeURIComponent(data.id)}`, { replace: true });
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
        if (data.workflowStatus === 'CANCELLED') {
          setIntent(data);
          setCancelledWarning(true);
          return;
        }
        if (data.workflowStatus !== 'PIN_VERIFIED') {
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

  async function handleContinue(e) {
    e.preventDefault();
    if (!intent || intent.mandatoryBlocked) return;

    if (trustSelection === 'I_DO_NOT_KNOW' && !cautionAcknowledged) {
      toast.error('Please review recipient details and check explicit confirmation before continuing.');
      return;
    }

    const challenge = sessionStorage.getItem(`sp_challenge_${intent.id}`);
    if (!challenge) {
      toast.error('Payment authorization session expired. Please verify your PIN again.');
      navigate('/send-money', { replace: true });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post(`/payments/intents/${encodeURIComponent(intent.id)}/trust`, {
        trustSelection,
        cautionAcknowledged: trustSelection === 'I_DO_NOT_KNOW' ? cautionAcknowledged : false,
        authorizationChallenge: challenge,
      });

      if (res.data.data.cancelled) {
        sessionStorage.removeItem(`sp_challenge_${intent.id}`);
        setCancelledWarning(true);
        return;
      }

      sessionStorage.setItem(`sp_challenge_${intent.id}`, res.data.data.authorizationChallenge);
      navigate(`/send-money/confirm?intent=${encodeURIComponent(intent.id)}`, { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to verify recipient trust');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    if (intent) {
      await api.post(`/payments/intents/${encodeURIComponent(intent.id)}/cancel`).catch(() => {});
      sessionStorage.removeItem(`sp_challenge_${intent.id}`);
    }
    navigate('/', { replace: true });
  }

  if (loading || !intent) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center text-xs text-[var(--sp-muted)]">
        Loading recipient risk assessment...
      </div>
    );
  }

  if (cancelledWarning) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <PaymentProgressBar currentStep={4} />
        <Card className="mx-auto max-w-lg space-y-4 text-center" padding="p-7">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[var(--sp-error-ink)] dark:bg-red-950/50">
            <XCircle className="h-7 w-7" />
          </div>
          <h1 className="text-lg font-extrabold text-[var(--sp-text)] dark:text-white">
            Payment Stopped for Your Safety
          </h1>
          <p className="text-xs leading-relaxed text-[var(--sp-muted)]">
            Because you selected <strong>I Do Not Trust This Recipient</strong>, this payment workflow was stopped and no money was deducted from your wallet.
          </p>
          <div className="flex flex-col gap-2.5 pt-2 sm:flex-row">
            <button
              type="button"
              onClick={() => navigate('/send-money', { replace: true })}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold hover:bg-slate-50 dark:border-slate-700"
            >
              Start New Payment
            </button>
            <button
              type="button"
              onClick={() => navigate('/', { replace: true })}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Home className="h-4 w-4" />
              Back to Dashboard
            </button>
          </div>
        </Card>
      </div>
    );
  }

  const isHighRisk = intent.riskLevel === 'HIGH_RISK' || intent.mandatoryBlocked;

  return (
    <CheckoutStage>
      <PaymentProgressBar currentStep={4} />

      <Card variant="glass" className="mx-auto max-w-lg space-y-5" padding="p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                isHighRisk
                  ? 'bg-red-50 text-[var(--sp-error-ink)] dark:bg-red-950/50'
                  : 'bg-amber-50 text-[var(--sp-warning-ink)] dark:bg-amber-950/50'
              }`}
            >
              {isHighRisk ? <ShieldAlert className="h-6 w-6" /> : <AlertTriangle className="h-6 w-6" />}
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--sp-text)] dark:text-white">
                Do You Trust This Recipient?
              </h1>
              <p className="text-xs text-[var(--sp-muted)]">
                Step 4 of Payment — Recipient verification check
              </p>
            </div>
          </div>
          <Badge status={intent.riskLevel}>{intent.riskLevel}</Badge>
        </div>

        {/* Recipient & Risk Information */}
        <div className="sp-glass-summary rounded-2xl p-4 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-[var(--sp-text)] dark:text-white">{intent.recipientName}</p>
              <p className="mt-0.5 break-all font-mono text-[var(--sp-muted)]">{intent.recipientIdentifier}</p>
              <span
                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  intent.isExternalRecipient
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                    : 'bg-[var(--sp-primary-soft)] text-[var(--sp-primary-ink)]'
                }`}
              >
                {intent.isExternalRecipient ? 'External Customer (Simulated)' : 'SmartPay User'}
              </span>
            </div>
            <span className="font-extrabold text-[var(--sp-primary-ink)] dark:text-[var(--sp-accent-ink)]">
              {formatINR(intent.amount)}
            </span>
          </div>

          <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700">
            {intent.trustDecisionReason && (
              <p className="mb-2 rounded-lg bg-amber-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                {intent.trustDecisionReason}
              </p>
            )}
            <p className="font-bold">
              Risk Score: {intent.riskScore}/100 ({String(intent.riskLevel || '').replace('_', ' ')})
            </p>
            <p className="mt-1 text-[var(--sp-muted)] dark:text-slate-300">{intent.riskExplanation}</p>
            {intent.riskIndicators?.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-4 text-[var(--sp-muted)] dark:text-slate-300">
                {intent.riskIndicators.map((ind, idx) => (
                  <li key={idx}>{ind}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {intent.mandatoryBlocked ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-[var(--sp-error)] p-4 text-xs font-bold leading-relaxed text-white">
              Mandatory Security Block: Verified high-risk fraud intelligence rules block payments to this recipient. Your trust selection cannot override this restriction.
            </div>
            <button
              type="button"
              onClick={handleCancel}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2.5 text-xs font-bold hover:bg-slate-50 dark:border-slate-700"
            >
              <Home className="h-4 w-4" />
              Return to Dashboard
            </button>
          </div>
        ) : (
          <form onSubmit={handleContinue} className="space-y-4">
            <div className="space-y-2.5">
              {[
                {
                  val: 'I_TRUST',
                  label: 'I Trust This Recipient',
                  desc: 'I know and verified this recipient directly.',
                },
                {
                  val: 'I_DO_NOT_TRUST',
                  label: 'I Do Not Trust This Recipient',
                  desc: 'Stop and cancel this payment immediately for my safety.',
                },
                {
                  val: 'I_DO_NOT_KNOW',
                  label: "I Don't Know This Recipient",
                  desc: 'Show caution warning and review recipient details before continuing.',
                },
              ].map((opt) => (
                <label
                  key={opt.val}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                    trustSelection === opt.val
                      ? 'border-[var(--sp-primary)] bg-[var(--sp-primary-soft)] dark:bg-[var(--sp-primary-soft)]'
                      : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="trustChoice"
                    className="mt-0.5"
                    checked={trustSelection === opt.val}
                    onChange={() => {
                      setTrustSelection(opt.val);
                      if (opt.val !== 'I_DO_NOT_KNOW') setCautionAcknowledged(false);
                    }}
                  />
                  <div>
                    <p className="font-bold text-[var(--sp-text)] dark:text-white">{opt.label}</p>
                    <p className="text-[var(--sp-muted)]">{opt.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            {trustSelection === 'I_DO_NOT_KNOW' && (
              <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <p className="font-bold">Additional Verification Warning</p>
                <p>
                  You indicated you do not know <strong>{intent.recipientName}</strong> ({intent.recipientIdentifier}). Please double-check the identifier and amount ({formatINR(intent.amount)}) before continuing.
                </p>
                <label className="flex cursor-pointer items-start gap-2 pt-1 font-semibold">
                  <input
                    type="checkbox"
                    checked={cautionAcknowledged}
                    onChange={(e) => setCautionAcknowledged(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>I have reviewed the recipient details and confirm I wish to proceed with caution.</span>
                </label>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={handleCancel}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold hover:bg-slate-50 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || (trustSelection === 'I_DO_NOT_KNOW' && !cautionAcknowledged)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl sp-btn-primary bg-[var(--sp-primary)] py-2.5 text-sm font-bold text-white shadow-md hover:opacity-90 disabled:opacity-50"
              >
                <span>
                  {submitting
                    ? 'Saving Choice...'
                    : trustSelection === 'I_DO_NOT_TRUST'
                    ? 'Stop & Cancel Payment'
                    : 'Continue to Confirmation'}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        )}
      </Card>
    </CheckoutStage>
  );
}
