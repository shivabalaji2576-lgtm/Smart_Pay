import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Home, Landmark, RotateCcw } from 'lucide-react';
import api from '../services/api';
import { Card, Badge, SkeletonCard } from '../components/common/UI';
import {
  AnimatedAmount,
  FailureShakeEffect,
  FailureStatusIcon,
  MotionButton,
  StaggerContainer,
  StaggerItem,
  SuccessCheckWithConfetti,
} from '../components/common/MotionPrimitives';
import { formatDateTime } from '../utils/format';

export default function BankBalanceResultPage() {
  const { enquiryId } = useParams();
  const navigate = useNavigate();

  const [enquiry, setEnquiry] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get(`/bank-balance/enquiries/${encodeURIComponent(enquiryId)}`)
      .then((res) => {
        const data = res.data.data.enquiry;
        if (data.status === 'AWAITING_PROVIDER_AUTH') {
          navigate(`/bank-balance/provider-auth/${enquiryId}`, { replace: true });
          return;
        }
        setEnquiry(data);
      })
      .catch(() => {
        toast.error('Bank balance result not found');
        navigate('/bank-balance', { replace: true });
      })
      .finally(() => setLoading(false));
  }, [enquiryId, navigate]);

  if (loading || !enquiry) {
    return (
      <div className="mx-auto max-w-md py-6">
        <SkeletonCard lines={6} />
      </div>
    );
  }

  const isSuccess = enquiry.status === 'COMPLETED' && enquiry.returnedBalance !== null;
  const isCancelled = enquiry.status === 'CANCELLED';
  const isTimeout = enquiry.status === 'TIMEOUT';
  const failureVariant = isCancelled
    ? 'cancelled'
    : isTimeout
    ? 'timeout'
    : enquiry.status === 'BANK_ERROR'
    ? 'server'
    : 'error';

  return (
    <StaggerContainer className="mx-auto max-w-md space-y-5 py-4">
      <StaggerItem>
        <FailureShakeEffect shakeKey={!isSuccess ? enquiry.id || 1 : 0}>
          <Card className="space-y-5" padding="p-4 sm:p-7">
            <div className="flex flex-col items-center text-center">
              {isSuccess ? (
                <SuccessCheckWithConfetti size={64} />
              ) : (
                <FailureStatusIcon variant={failureVariant} />
              )}

              <h1 className="mt-3 text-xl font-extrabold text-[var(--sp-text)]">
                {isSuccess
                  ? 'Bank Balance Retrieved'
                  : enquiry.status === 'INVALID_PIN'
                  ? 'Authentication Failed'
                  : isCancelled
                  ? 'Balance Enquiry Cancelled'
                  : isTimeout
                  ? 'Provider Request Timed Out'
                  : 'Bank Server Error'}
              </h1>

              {isSuccess && (
                <>
                  <p className="mt-2 text-3xl font-extrabold" style={{ color: 'var(--sp-success-ink)' }}>
                    <AnimatedAmount value={enquiry.returnedBalance} />
                  </p>
                  <div className="mt-2">
                    <Badge tone="warning">
                      {enquiry.isSimulatedResult ? 'SIMULATED BANK BALANCE (DEMO MODE)' : 'LIVE VERIFIED BALANCE'}
                    </Badge>
                  </div>
                </>
              )}

              {!isSuccess && (
                <div className="mt-2">
                  <Badge status="FAILED">{enquiry.status}</Badge>
                </div>
              )}
            </div>

            {/* Account Details */}
            <div className="space-y-2.5 rounded-2xl border border-[var(--sp-border)] bg-[var(--sp-surface-muted)] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Bank Name</span>
                <span className="flex items-center gap-1 font-bold text-[var(--sp-text)]">
                  <Landmark className="h-3.5 w-3.5" style={{ color: 'var(--sp-accent-ink)' }} />
                  {enquiry.bankName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Account Number</span>
                <span className="font-mono font-semibold">{enquiry.maskedAccountNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--sp-muted)]">IFSC Code</span>
                <span className="font-mono">{enquiry.ifscCode}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="shrink-0 text-[var(--sp-muted)]">Enquiry Reference</span>
                <span className="min-w-0 break-all text-right font-mono font-semibold">{enquiry.enquiryRef}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--sp-muted)]">Checked At</span>
                <span>{formatDateTime(enquiry.completedAt || enquiry.updatedAt)}</span>
              </div>
            </div>

            {!isSuccess && (
              <div
                className="rounded-xl border p-3 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--sp-error-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-error) 35%, transparent)',
                  color: 'var(--sp-error-ink)',
                }}
              >
                {enquiry.providerMessage || 'Could not retrieve bank balance. Please retry.'}
              </div>
            )}

            {/* Strict separation note without mixing SmartPay wallet figure onto bank balance card */}
            {isSuccess && (
              <p
                className="rounded-xl border px-3.5 py-2.5 text-center text-[11px] font-medium"
                style={{
                  backgroundColor: 'var(--sp-primary-soft)',
                  borderColor: 'color-mix(in srgb, var(--sp-primary) 26%, transparent)',
                  color: 'var(--sp-primary-ink)',
                }}
              >
                Bank balance enquiry is separate from your internal SmartPay Wallet.
              </p>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <MotionButton
                variant="secondary"
                onClick={() => navigate(`/bank-balance?bank=${encodeURIComponent(enquiry.linkedBankAccountId)}`)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              >
                <RotateCcw className="h-4 w-4" />
                {isSuccess ? 'Check Another Bank' : 'Retry Balance Check'}
              </MotionButton>
              <MotionButton
                onClick={() => navigate('/')}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold"
              >
                <Home className="h-4 w-4" />
                Back to Dashboard
              </MotionButton>
            </div>
          </Card>
        </FailureShakeEffect>
      </StaggerItem>
    </StaggerContainer>
  );
}
