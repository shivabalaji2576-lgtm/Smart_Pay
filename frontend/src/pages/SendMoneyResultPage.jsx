import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, XCircle, Clock, Download, Home, RefreshCw, RotateCcw } from 'lucide-react';
import api from '../services/api';
import {
  AnimatedAmount,
  FailureShakeEffect,
  FailureStatusIcon,
  MotionButton,
  StaggerContainer,
  StaggerItem,
  SuccessCheckWithConfetti,
} from '../components/common/MotionPrimitives';
import { Card, Badge, CheckoutStage, SkeletonCard } from '../components/common/UI';
import PaymentProgressBar from '../components/payments/PaymentProgressBar';
import { formatINR, formatDateTime } from '../utils/format';
import { playPaymentSuccessSound } from '../utils/paymentSound';

/**
 * STEP 7 – PAYMENT RESULT SCREEN
 * Handles Success, Failed (with retry/return), and Pending ("Payment Processing" + status refresh).
 */
export default function SendMoneyResultPage() {
  const { transactionId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();

  const [transaction, setTransaction] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadResult = useCallback(async () => {
    try {
      const [txnRes, walRes] = await Promise.all([
        api.get(`/transactions/${encodeURIComponent(transactionId)}`),
        api.get('/wallet'),
      ]);
      setTransaction(txnRes.data.data.transaction);
      setWalletBalance(walRes.data.data.wallet?.balance ?? null);
    } catch {
      toast.error('Transaction result not found');
      navigate('/', { replace: true });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [transactionId, navigate]);

  useEffect(() => {
    loadResult();
  }, [loadResult]);

  useEffect(() => {
    if (transaction?.status === 'SUCCESS' && state?.justCompleted) {
      playPaymentSuccessSound(`txn:${transaction._id}`);
    }
  }, [transaction?._id, transaction?.status, state?.justCompleted]);

  async function handleDownloadReceipt() {
    if (!transaction) return;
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
    } catch {
      toast.error('Failed to download PDF receipt');
    }
  }

  if (loading || !transaction) {
    return (
      <div className="mx-auto max-w-md py-6">
        <SkeletonCard lines={6} />
      </div>
    );
  }

  const isSuccess = transaction.status === 'SUCCESS';
  const isFailed = transaction.status === 'FAILED';
  const isPending = !isSuccess && !isFailed;

  return (
    <CheckoutStage>
    <StaggerContainer className="space-y-5">
      <StaggerItem>
        <PaymentProgressBar currentStep={6} />
      </StaggerItem>

      <StaggerItem>
        <FailureShakeEffect shakeKey={isFailed ? transaction._id : 0}>
          <Card variant="glass" className="mx-auto max-w-md space-y-5" padding="p-4 sm:p-7">
            <div className="flex flex-col items-center text-center">
              {isSuccess ? (
                <SuccessCheckWithConfetti size={64} />
              ) : isFailed ? (
                <FailureStatusIcon variant="error" />
              ) : (
                <FailureStatusIcon variant="timeout" />
              )}

              <h1 className="mt-3 text-xl font-extrabold text-[var(--sp-text)]">
                {isSuccess
                  ? 'Payment Successful'
                  : isFailed
                  ? 'Payment Failed'
                  : 'Payment Processing'}
              </h1>
              <p className="mt-1 text-2xl font-extrabold" style={{ color: 'var(--sp-primary-ink)' }}>
                <AnimatedAmount value={transaction.amount} />
              </p>
              <div className="mt-2">
                <Badge status={transaction.status}>{transaction.status}</Badge>
              </div>
            </div>

            <div className="sp-glass-summary space-y-2.5 rounded-2xl p-4 text-xs">
              <div className="flex justify-between gap-2">
                <span className="shrink-0 text-[var(--sp-muted)]">Recipient Name</span>
                <span className="min-w-0 break-words text-right font-bold">{transaction.recipientName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="shrink-0 text-[var(--sp-muted)]">Recipient Identifier</span>
                <span className="min-w-0 break-all text-right font-mono text-[var(--sp-muted)]">{transaction.recipientIdentifier}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="shrink-0 text-[var(--sp-muted)]">Transaction ID</span>
                <span className="min-w-0 break-all text-right font-mono font-semibold">{transaction.referenceId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Date & Time</span>
                <span className="font-medium">{formatDateTime(transaction.createdAt)}</span>
              </div>
              {isSuccess && walletBalance !== null && (
                <div className="flex justify-between gap-2 border-t border-[var(--sp-border)] pt-2.5">
                  <span className="text-[var(--sp-muted)]">Updated Wallet Balance</span>
                  <span className="font-extrabold" style={{ color: 'var(--sp-success-ink)' }}>
                    <AnimatedAmount value={walletBalance} />
                  </span>
                </div>
              )}
              {isFailed && (
                <p
                  className="rounded-xl p-2.5 font-semibold"
                  style={{ backgroundColor: 'var(--sp-error-soft)', color: 'var(--sp-error-ink)' }}
                >
                  {transaction.failureReason || 'The simulated transaction could not be completed. Your wallet balance was not deducted.'}
                </p>
              )}
              {isPending && (
                <p
                  className="rounded-xl p-2.5 font-semibold"
                  style={{ backgroundColor: 'var(--sp-warning-soft)', color: 'var(--sp-warning-ink)' }}
                >
                  This transaction is still processing on the backend ledger. Check transaction status again shortly.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              {isSuccess && (
                <MotionButton
                  variant="secondary"
                  onClick={handleDownloadReceipt}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
                >
                  <Download className="h-4 w-4" />
                  Download Receipt
                </MotionButton>
              )}
              {isFailed && (
                <MotionButton
                  variant="secondary"
                  onClick={() => navigate('/send-money')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
                >
                  <RotateCcw className="h-4 w-4" />
                  Retry Payment
                </MotionButton>
              )}
              {isPending && (
                <MotionButton
                  variant="secondary"
                  disabled={refreshing}
                  onClick={() => {
                    setRefreshing(true);
                    loadResult();
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
                >
                  <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                  Check Transaction Status
                </MotionButton>
              )}
              <MotionButton
                onClick={() => navigate('/')}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold"
              >
                <Home className="h-4 w-4" />
                Back to Dashboard
              </MotionButton>
            </div>
          </Card>
        </FailureShakeEffect>
      </StaggerItem>
    </StaggerContainer>
    </CheckoutStage>
  );
}
