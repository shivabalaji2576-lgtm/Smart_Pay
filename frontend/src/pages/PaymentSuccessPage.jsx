import React, { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { CheckCircle2, Download, Home, ArrowLeft } from 'lucide-react';
import api from '../services/api';
import {
  AnimatedAmount,
  MotionButton,
  StaggerContainer,
  StaggerItem,
  SuccessCheckWithConfetti,
} from '../components/common/MotionPrimitives';
import { Card, Badge, CheckoutStage } from '../components/common/UI';
import { formatDateTime } from '../utils/format';
import { playPaymentSuccessSound } from '../utils/paymentSound';

export default function PaymentSuccessPage() {
  const { state } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!state) {
      navigate('/', { replace: true });
      return;
    }
    const key = state.soundKey || `success:${state.transactionId || state.referenceId || Date.now()}`;
    playPaymentSuccessSound(key);
  }, [state, navigate]);

  if (!state) return null;

  const {
    title = 'Payment Successful',
    subtitle = 'Your transaction was completed securely.',
    amount,
    recipient,
    category = 'SmartPay Payment',
    referenceId,
    transactionId,
    timestamp,
    returnTo = '/',
    returnLabel = 'Done',
  } = state;

  async function handleDownloadReceipt() {
    if (!transactionId) return;
    try {
      const res = await api.get(`/transactions/${transactionId}/receipt`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `SmartPay-Receipt-${referenceId || transactionId}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error('Failed to download PDF receipt');
    }
  }

  return (
    <CheckoutStage>
      <StaggerContainer className="space-y-5">
        <StaggerItem>
          <Card variant="glass" className="mx-auto max-w-md space-y-5" padding="p-4 sm:p-7">
            <div className="flex flex-col items-center text-center">
              <SuccessCheckWithConfetti size={64} />

              <h1 className="mt-3 text-xl font-extrabold text-[var(--sp-text)]">{title}</h1>
              {amount !== undefined && amount !== null && Number.isFinite(Number(amount)) && (
                <p className="mt-1 text-2xl font-extrabold" style={{ color: 'var(--sp-primary-ink)' }}>
                  <AnimatedAmount value={Number(amount)} />
                </p>
              )}
              <div className="mt-2">
                <Badge status="SUCCESS">SUCCESS</Badge>
              </div>
              {subtitle && (
                <p className="mt-2 text-xs text-[var(--sp-muted)]">{subtitle}</p>
              )}
            </div>

            <div className="space-y-2.5 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-4 text-xs">
              {recipient && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--sp-muted)]">Paid To</span>
                  <span className="font-bold text-[var(--sp-text)] text-right">{recipient}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Type</span>
                <span className="font-semibold text-[var(--sp-text)] text-right">{category}</span>
              </div>
              {referenceId && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--sp-muted)]">Reference ID</span>
                  <span className="font-mono font-semibold text-[var(--sp-text)]">{referenceId}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Completed At</span>
                <span className="font-semibold text-[var(--sp-text)]">
                  {formatDateTime(timestamp || new Date().toISOString())}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--sp-border)]">
                <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Verified by SmartPay
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              {transactionId && (
                <MotionButton
                  type="button"
                  onClick={handleDownloadReceipt}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-4 py-2.5 text-xs font-bold text-[var(--sp-text)] hover:border-[var(--sp-primary)]"
                >
                  <Download className="h-3.5 w-3.5" /> Download Receipt
                </MotionButton>
              )}
              <MotionButton
                type="button"
                onClick={() => navigate(returnTo)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl sp-btn-primary bg-[var(--sp-primary)] px-4 py-2.5 text-xs font-bold text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> {returnLabel}
              </MotionButton>
              {returnTo !== '/' && (
                <MotionButton
                  type="button"
                  onClick={() => navigate('/')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--sp-border)] bg-[var(--sp-surface)] px-4 py-2.5 text-xs font-bold text-[var(--sp-text)]"
                >
                  <Home className="h-3.5 w-3.5" /> Home
                </MotionButton>
              )}
            </div>
          </Card>
        </StaggerItem>
      </StaggerContainer>
    </CheckoutStage>
  );
}
