import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import {
  CheckCircle2,
  Clock,
  Download,
  Home,
  QrCode,
  Receipt,
  Share2,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { fetchCurrentUser } from '../store/slices/authSlice';
import { Badge, Card, CheckoutStage, SkeletonCard } from '../components/common/UI';
import QrPaymentProgress from '../components/payments/QrPaymentProgress';
import { formatDateTime, formatINR } from '../utils/format';
import { getQrRouteForIntent, resolveQrMethodLabel } from '../utils/qrPaymentFlow';
import { playPaymentSuccessSound } from '../utils/paymentSound';

export default function QrPaymentResultPage() {
  const { paymentIntentId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [intent, setIntent] = useState(state?.intent || null);
  const [transaction, setTransaction] = useState(state?.transaction || null);
  const [walletBalance, setWalletBalance] = useState(
    state?.walletBalance !== undefined ? state.walletBalance : null
  );
  const [loading, setLoading] = useState(!state?.intent);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [intentRes, walletRes] = await Promise.all([
          api.get(`/payments/intents/${paymentIntentId}`),
          api.get('/wallet/balance'),
        ]);
        if (!active) return;

        const latestIntent = intentRes.data?.data?.intent;
        if (!latestIntent) {
          navigate('/scan-pay', { replace: true });
          return;
        }
        if (
          !['SUCCESS', 'FAILED', 'PENDING', 'PROCESSING', 'BLOCKED'].includes(
            latestIntent.workflowStatus
          )
        ) {
          navigate(getQrRouteForIntent(latestIntent), { replace: true });
          return;
        }
        setIntent(latestIntent);

        const latestWalletBal = walletRes.data?.data?.wallet?.balance;
        if (latestWalletBal !== undefined) {
          setWalletBalance(latestWalletBal);
        }

        if (latestIntent.transactionId && !state?.transaction) {
          const txnRes = await api.get(`/transactions/${latestIntent.transactionId}`);
          if (active && txnRes.data?.data?.transaction) {
            setTransaction(txnRes.data.data.transaction);
          }
        }
        dispatch(fetchCurrentUser());
      } catch (err) {
        if (!active) return;
        toast.error(err.response?.data?.message || 'Unable to load payment receipt.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [paymentIntentId, state?.transaction, navigate, dispatch]);

  useEffect(() => {
    const resolvedStatus = transaction?.status || intent?.workflowStatus;
    if (state?.justCompleted && resolvedStatus === 'SUCCESS') {
      playPaymentSuccessSound(`qr:${paymentIntentId}`);
    }
  }, [paymentIntentId, state?.justCompleted, transaction?.status, intent?.workflowStatus]);

  async function handleDownloadReceipt() {
    if (!transaction?._id) {
      toast.error('Receipt PDF is only available once a transaction record exists.');
      return;
    }
    try {
      const res = await api.get(`/transactions/${transaction._id}/receipt`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SmartPay-Receipt-${transaction.referenceId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('PDF receipt downloaded.');
    } catch {
      toast.error('Failed to download PDF receipt.');
    }
  }

  async function handleShareReceipt() {
    const refId = transaction?.referenceId || intent?.intentRef;
    const summaryText = [
      'SmartPay Simulated Payment Receipt',
      `Status: ${intent?.workflowStatus}`,
      `Amount: ${formatINR(transaction?.amount ?? intent?.amount)}`,
      `Recipient: ${transaction?.recipientName || intent?.recipientName} (${transaction?.recipientIdentifier || intent?.recipientIdentifier})`,
      `Transaction ID: ${refId}`,
      `Date: ${formatDateTime(transaction?.createdAt || intent?.updatedAt)}`,
      `Method: ${resolveQrMethodLabel(intent, transaction)}`,
    ].join('\n');

    try {
      if (navigator.share) {
        await navigator.share({
          title: `SmartPay Receipt ${refId}`,
          text: summaryText,
        });
      } else {
        await navigator.clipboard.writeText(summaryText);
        toast.success('Receipt summary copied to clipboard.');
      }
    } catch {
      // ignore user-cancelled share dialog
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

  const status = transaction?.status || intent.workflowStatus;
  const isSuccess = status === 'SUCCESS';
  const isPending = status === 'PENDING' || status === 'PROCESSING';
  const paidAmount = transaction?.amount ?? intent.amount;

  return (
    <CheckoutStage className="mx-auto max-w-xl space-y-4">
      <QrPaymentProgress currentStep={5} />

      <Card variant="glass" animateIn className="space-y-5 text-center">
        <div className="flex flex-col items-center gap-2 pt-2">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full shadow-lg ${
              isSuccess
                ? 'bg-emerald-500/20 text-emerald-500'
                : isPending
                ? 'bg-amber-500/20 text-amber-500'
                : 'bg-rose-500/20 text-rose-500'
            }`}
          >
            {isSuccess ? (
              <CheckCircle2 className="h-9 w-9" />
            ) : isPending ? (
              <Clock className="h-9 w-9" />
            ) : (
              <XCircle className="h-9 w-9" />
            )}
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--sp-text)] dark:text-white">
            {isSuccess
              ? 'Payment Successful!'
              : isPending
              ? 'Payment Processing...'
              : status === 'BLOCKED'
              ? 'Payment Blocked'
              : 'Payment Failed'}
          </h1>

          <p className="text-3xl font-black tracking-tight text-[var(--sp-text)] dark:text-white">
            {formatINR(paidAmount)}
          </p>

          <p className="text-xs text-[var(--sp-muted)] dark:text-slate-300">
            {isSuccess
              ? `Paid to ${transaction?.recipientName || intent.recipientName}`
              : intent.failureReason || 'No funds were deducted from your simulated wallet.'}
          </p>
        </div>

        {/* Receipt Breakdown */}
        <div className="sp-glass-summary space-y-2.5 rounded-2xl p-4 text-left text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--sp-muted)] dark:text-slate-300">Status</span>
            <Badge status={status}>{status}</Badge>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Recipient Name</span>
            <span className="min-w-0 break-words text-right font-bold text-[var(--sp-text)] dark:text-white">
              {transaction?.recipientName || intent.recipientName}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Recipient UPI / ID</span>
            <span className="min-w-0 break-all text-right font-mono font-semibold text-[var(--sp-text)] dark:text-white">
              {transaction?.recipientIdentifier || intent.recipientIdentifier}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Transaction ID</span>
            <span className="min-w-0 break-all text-right font-mono font-semibold text-[var(--sp-text)] dark:text-white">
              {transaction?.referenceId || intent.intentRef}
            </span>
          </div>
          {transaction?.transferId && (
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Transfer ID</span>
              <span className="min-w-0 break-all text-right font-mono font-semibold text-[var(--sp-text)] dark:text-white">
                {transaction.transferId}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Date & Time</span>
            <span className="min-w-0 text-right font-semibold text-[var(--sp-text)] dark:text-white">
              {formatDateTime(transaction?.createdAt || intent.updatedAt)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">Payment Method</span>
            <span className="min-w-0 break-words font-semibold text-[var(--sp-text)] dark:text-white sm:text-right">
              {resolveQrMethodLabel(intent, transaction)}
            </span>
          </div>
          {walletBalance !== null && (
            <div className="flex items-center justify-between gap-2 border-t border-[var(--sp-border)] pt-2">
              <span className="shrink-0 text-[var(--sp-muted)] dark:text-slate-300">
                Updated Wallet Balance
              </span>
              <span className="font-extrabold text-teal-700 dark:text-teal-300">
                {formatINR(walletBalance)}
              </span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {transaction?._id && (
            <button
              type="button"
              onClick={handleDownloadReceipt}
              className="sp-btn-primary flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
            >
              <Download className="h-4 w-4" />
              Download PDF Receipt
            </button>
          )}
          <button
            type="button"
            onClick={handleShareReceipt}
            className="sp-btn-secondary flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
          >
            <Share2 className="h-4 w-4" />
            Share / Copy Receipt
          </button>
          <Link
            to="/transactions"
            className="sp-btn-secondary flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
          >
            <Receipt className="h-4 w-4" />
            View History
          </Link>
          <Link
            to="/scan-pay"
            className="sp-btn-secondary flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
          >
            <QrCode className="h-4 w-4" />
            Back to Scan & Pay
          </Link>
        </div>

        <div className="pt-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--sp-primary-ink)] hover:underline"
          >
            <Home className="h-3.5 w-3.5" />
            Return to Dashboard
          </Link>
        </div>
      </Card>
    </CheckoutStage>
  );
}
